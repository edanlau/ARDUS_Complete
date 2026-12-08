"""OV9281 frame receiver for a Raspberry Pi, with optional on-screen display.

Connects to onboard_files/ov9281_stream.c on the DE10-Nano (TCP port 5000).
Each frame on the wire is:
    [uint32 0x55AA55AA][uint32 frame_id][WIDTH*HEIGHT bytes of 8-bit pixels]
Both header fields are little-endian.

Usage:
    python3 recv_ov9281_pi.py              # show frames in a window (press q or Esc to quit)
    python3 recv_ov9281_pi.py --headless   # no window, status text only

Prints fps, throughput and dropped frames once per second. In live mode
frame_id is the FPGA's hardware counter, so a jump in frame_id means camera
frames the DE10 never captured.
"""

import argparse
import socket
import struct
import time

import numpy as np

HOST = "192.168.7.1"
PORT = 5000
WIDTH = 1280
HEIGHT = 800
FRAME = WIDTH * HEIGHT
MAGIC = 0x55AA55AA
REPORT_EVERY_S = 1.0
WINDOW = "OV9281 (q / Esc to quit)"


def recv_exact(s, n):
    buf = bytearray(n)
    view = memoryview(buf)
    got = 0
    while got < n:
        k = s.recv_into(view[got:], n - got)
        if k == 0:
            raise ConnectionError("DE10 closed stream")
        got += k
    return buf


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--headless", action="store_true", help="don't open a display window")
    args = ap.parse_args()

    cv2 = None
    if not args.headless:
        import cv2  # sudo apt install python3-opencv
        cv2.namedWindow(WINDOW, cv2.WINDOW_NORMAL)
        cv2.resizeWindow(WINDOW, WIDTH, HEIGHT)

    s = socket.create_connection((HOST, PORT))
    s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4 << 20)
    print(f"Connected to {HOST}:{PORT}")

    last_fid = None
    dropped_total = 0
    frames = dropped = 0
    fps = 0.0
    t_report = time.monotonic()
    try:
        while True:
            magic, fid = struct.unpack("<II", recv_exact(s, 8))
            if magic != MAGIC:
                raise RuntimeError(f"lost sync after frame {last_fid}")
            img = np.frombuffer(recv_exact(s, FRAME), np.uint8).reshape(HEIGHT, WIDTH)
            # ... hand img to your pipeline here ...

            if last_fid is not None:
                gap = (fid - last_fid - 1) & 0xFFFFFFFF
                if gap > 1000:  # counter reset or out-of-order id, not a real drop
                    print(f"frame_id jumped {last_fid} -> {fid}; ignoring")
                else:
                    dropped += gap
            last_fid = fid
            frames += 1

            now = time.monotonic()
            if now - t_report >= REPORT_EVERY_S:
                fps = frames / (now - t_report)
                dropped_total += dropped
                print(f"frame {fid}: {fps:5.1f} fps, {fps * FRAME * 8 / 1e6:6.1f} Mb/s, "
                      f"dropped {dropped} (total {dropped_total})")
                frames = dropped = 0
                t_report = now

            if cv2 is not None:
                # Overlay on a copy so img stays the untouched camera data.
                view = img.copy()
                cv2.putText(view, f"frame {fid}  {fps:.1f} fps  dropped {dropped_total}",
                            (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.8, 255, 2)
                cv2.imshow(WINDOW, view)
                key = cv2.waitKey(1) & 0xFF
                if key in (ord("q"), 27):
                    break
                if cv2.getWindowProperty(WINDOW, cv2.WND_PROP_VISIBLE) < 1:
                    break  # window closed with the X button
    except KeyboardInterrupt:
        pass
    finally:
        s.close()
        if cv2 is not None:
            cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
