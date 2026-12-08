// Records what a CDP-driven browser shows into an MP4 (test evidence / backup demo video).
// Frames come from Page.startScreencast; ffmpeg runs in Docker (linuxserver/ffmpeg, multi-arch),
// so nothing is installed on the host. Frames are re-emitted at a fixed rate so the video
// plays in real time even when the page does not change.
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const FFMPEG_IMAGE = process.env.FFMPEG_IMAGE || 'linuxserver/ffmpeg:latest';

export async function startRecording(b, file, { fps = 10, width = 1920, height = 1080 } = {}) {
  const dir = path.dirname(path.resolve(file));
  fs.mkdirSync(dir, { recursive: true });
  const name = path.basename(file);
  const ff = spawn('docker', [
    'run', '--rm', '-i', '-v', `${dir}:/out`, '--entrypoint', 'ffmpeg', FFMPEG_IMAGE,
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
    '-vf', `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    `/out/${name}`,
  ], { stdio: ['pipe', 'ignore', 'inherit'] });

  let last = null;
  let lastFrameAt = Date.now();
  const onFrame = async ({ data, sessionId }) => {
    last = Buffer.from(data, 'base64');
    lastFrameAt = Date.now();
    b.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  };
  b.on('Page.screencastFrame', onFrame);
  const startCast = () => b.send('Page.startScreencast', { format: 'jpeg', quality: 80, maxWidth: width, maxHeight: height, everyNthFrame: 1 }).catch(() => {});
  await startCast();
  // Watchdog: navigating to another origin swaps the renderer and silently ends the screencast.
  // The UI repaints at least every 500 ms (data ages), so 2 s without a frame means: restart it.
  const watchdog = setInterval(() => {
    if (Date.now() - lastFrameAt > 2000) {
      lastFrameAt = Date.now();
      startCast();
    }
  }, 1000);
  // Wall-clock pacing: if the event loop stalls, catch up by repeating the last frame,
  // so the video always plays in real time.
  const t0 = Date.now();
  let written = 0;
  const timer = setInterval(() => {
    if (!last || !ff.stdin.writable) return;
    const due = Math.floor(((Date.now() - t0) * fps) / 1000);
    while (written < due) {
      ff.stdin.write(last);
      written++;
    }
  }, 1000 / fps);

  return {
    file,
    /** Call after a navigation to resume capture immediately. */
    restart: startCast,
    async stop() {
      clearInterval(timer);
      clearInterval(watchdog);
      await b.send('Page.stopScreencast').catch(() => {});
      b.off('Page.screencastFrame', onFrame);
      ff.stdin.end();
      await new Promise((r) => ff.on('close', r));
      return file;
    },
  };
}
