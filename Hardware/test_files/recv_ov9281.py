import argparse
import socket
import struct
import threading
import time
import cv2
import numpy as np

WIDTH = 1280
HEIGHT = 800
FRAME_BYTES = WIDTH * HEIGHT
MAGIC = 0x55AA55AA

class FrameReceiver:
    def __init__(self, host: str, port: int):
        self.host = host
        self.port = port
        self.latest_frame = None
        self.latest_id = 0
        self.rx_frames = 0
        self.lock = threading.Lock()
        self.running = True

    @staticmethod
    def _recv_exact(sock: socket.socket, mv: memoryview):
        pos = 0
        total = len(mv)
        while pos < total:
            n = sock.recv_into(mv[pos:], total - pos)
            if not n:
                raise ConnectionError("Server closed connection")
            pos += n

    def start(self):
        t = threading.Thread(target=self._rx_loop, daemon=True)
        t.start()

    def _rx_loop(self):
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4 * 1024 * 1024)
        sock.connect((self.host, self.port))
        print(f"Connected to {self.host}:{self.port}")

        hdr_buf = bytearray(8)
        hdr_mv = memoryview(hdr_buf)
        buf_a = bytearray(FRAME_BYTES)
        buf_b = bytearray(FRAME_BYTES)
        mv_a = memoryview(buf_a)
        mv_b = memoryview(buf_b)
        toggle = False

        try:
            while self.running:
                self._recv_exact(sock, hdr_mv)
                magic, frame_id = struct.unpack("<II", hdr_buf)
                if magic != MAGIC:
                    raise ValueError(f"Bad frame magic: 0x{magic:08X}")

                cur_buf = buf_b if toggle else buf_a
                cur_mv = mv_b if toggle else mv_a
                self._recv_exact(sock, cur_mv)

                img = np.frombuffer(cur_buf, dtype=np.uint8).reshape((HEIGHT, WIDTH))
                with self.lock:
                    self.latest_frame = img
                    self.latest_id = frame_id
                    self.rx_frames += 1
                toggle = not toggle
        except Exception as e:
            if self.running:
                print(f"Receiver stopped: {e}")
        finally:
            sock.close()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="192.168.1.50")
    parser.add_argument("--port", type=int, default=5000)
    args = parser.parse_args()

    rx = FrameReceiver(args.host, args.port)
    rx.start()

    last_t = time.perf_counter()
    last_rx = 0
    disp_frames = 0
    rx_fps = 0.0
    disp_fps = 0.0

    cv2.namedWindow("OV9281 FPGA Stream", cv2.WINDOW_NORMAL)
    try:
        while True:
            with rx.lock:
                frame = rx.latest_frame
                fid = rx.latest_id
                cur_rx = rx.rx_frames

            if frame is not None:
                vis = cv2.cvtColor(frame, cv2.COLOR_GRAY2BGR)
                cv2.putText(
                    vis,
                    f"FPGA RX: {rx_fps:.1f} FPS ({rx_fps * 1.024:.1f} MB/s) | Display: {disp_fps:.1f} FPS | Frame #{fid}",
                    (20, 36),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.8,
                    (0, 255, 0),
                    2,
                )
                cv2.imshow("OV9281 FPGA Stream", vis)
                disp_frames += 1

            now = time.perf_counter()
            dt = now - last_t
            if dt >= 1.0:
                rx_fps = (cur_rx - last_rx) / dt
                disp_fps = disp_frames / dt
                print(f"Network RX: {rx_fps:5.1f} FPS ({rx_fps * 1.024:5.1f} MB/s) | Display: {disp_fps:5.1f} FPS")
                last_rx = cur_rx
                disp_frames = 0
                last_t = now

            if (cv2.waitKey(1) & 0xFF) == ord("q"):
                break
    finally:
        rx.running = False
        cv2.destroyAllWindows()

if __name__ == "__main__":
    main()
