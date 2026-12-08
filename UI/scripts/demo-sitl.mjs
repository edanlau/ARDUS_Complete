// npm run demo:sitl  — live demo with the real PX4 autopilot (PX4 SITL, SIH) in Docker.
//
//   1. checks Docker (starts Docker Desktop on Windows if needed) and the PX4 image
//   2. starts a fresh PX4 SITL container (full battery, sim speed x3)
//   3. starts Mission Control with SOURCE=sitl (RTL/Land enabled: SITL only)
//   4. opens the browser on the Plan tab
// Ctrl+C stops everything.
//
// Options: --online (fetch missing map tiles), --speed N (PX4 sim speed, default 3),
//          --port N (default 4000), --no-open
import { spawn, execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const mcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const IMAGE = process.env.PX4_IMAGE || 'px4io/px4-sitl:v1.18.0';
const CONTAINER = 'ardus-px4-sitl';
const PORT = Number(opt('port', 4000));
const SPEED = opt('speed', '3');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (m) => console.log(`\x1b[36m[demo:sitl]\x1b[0m ${m}`);
const fail = (m) => {
  console.error(`\x1b[31m[demo:sitl] ${m}\x1b[0m`);
  process.exit(1);
};
const docker = (...a) => spawnSync('docker', a, { encoding: 'utf8' });

// ---------------------------------------------------------------- 1. Docker
if (docker('version').error) fail('Docker is not installed. Install Docker Desktop, or run the built-in simulator instead: npm run demo');
if (docker('info').status !== 0) {
  const exe = [path.join(process.env.ProgramFiles || '', 'Docker', 'Docker', 'Docker Desktop.exe'), path.join(process.env.LOCALAPPDATA || '', 'Programs', 'DockerDesktop', 'Docker Desktop.exe')].find((p) => fs.existsSync(p));
  if (!exe) fail('Docker is not running. Start Docker Desktop, then run this again.');
  say('Starting Docker Desktop…');
  spawn(exe, [], { detached: true, stdio: 'ignore' }).unref();
  let ok = false;
  for (let i = 0; i < 60 && !ok; i++) {
    await sleep(3000);
    ok = docker('info').status === 0;
  }
  if (!ok) fail('Docker Desktop did not start in 3 minutes.');
}
if (docker('image', 'inspect', IMAGE).status !== 0) {
  say(`Pulling ${IMAGE} (needs Internet, about 170 MB)…`);
  if (spawnSync('docker', ['pull', IMAGE], { stdio: 'inherit' }).status !== 0) fail(`Could not pull ${IMAGE}. Pull it in advance on a good connection.`);
}

// ---------------------------------------------------------------- 2. PX4 SITL
for (const name of [CONTAINER, 'px4sitl']) docker('rm', '-f', name); // fresh vehicle, frees UDP ports
say(`Starting PX4 SITL (${IMAGE}, SIH, speed x${SPEED})…`);
if (docker('run', '-dit', '--name', CONTAINER, '-e', `PX4_SIM_SPEED_FACTOR=${SPEED}`, IMAGE).status !== 0) fail('Could not start the PX4 container.');
let ready = false;
for (let i = 0; i < 60 && !ready; i++) {
  await sleep(500);
  ready = /Ready for takeoff/.test(docker('logs', CONTAINER).stdout + docker('logs', CONTAINER).stderr);
}
if (!ready) fail(`PX4 did not report "Ready for takeoff". See: docker logs ${CONTAINER}`);
// SIH drains its simulated battery to 50 % in 60 s by default: make it last like a real pack (30 min).
docker('exec', CONTAINER, 'sh', '-c', 'cd /root && /opt/px4/bin/px4-param set SIM_BAT_DRAIN 1800');
say('PX4 is up: "Ready for takeoff" (simulated battery: 30 min).');

// ---------------------------------------------------------------- 3. Mission Control
if (!fs.existsSync(path.join(mcDir, 'client', 'dist', 'index.html'))) {
  say('Building the UI…');
  if (spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], { cwd: mcDir, stdio: 'inherit', shell: process.platform === 'win32' }).status !== 0) fail('UI build failed.');
}
try {
  await fetch(`http://localhost:${PORT}/api/info`, { signal: AbortSignal.timeout(800) });
  fail(`Port ${PORT} is already in use: close the other Mission Control server (or use --port 4001).`);
} catch {}
const tileDir = path.join(mcDir, 'server', 'data', 'tiles');
const countTiles = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? countTiles(path.join(d, e.name)) : e.name.endsWith('.tile') ? 1 : 0), 0) : 0);
const tiles = countTiles(tileDir);
const online = args.includes('--online') || tiles < 50;
say(`Map tiles: ${tiles} cached → ${online ? 'online (missing tiles fetched)' : 'OFFLINE (cache only, no Wi-Fi needed)'}.`);

const server = spawn(process.execPath, ['index.js'], {
  cwd: path.join(mcDir, 'server'),
  env: {
    ...process.env,
    PORT: String(PORT),
    SOURCE: 'sitl',
    ENABLE_EMERGENCY_CMDS: 'true', // SITL ONLY: never on the real drone without a bench test
    TILES_ONLINE: online ? 'true' : 'false',
    ERSDS_FLIGHTS_DIR: path.join(mcDir, 'server', 'data', 'demo_flights_sitl'),
    PX4_LABEL: `PX4 SITL ${IMAGE.split(':')[1] || ''}`.trim(),
  },
  stdio: ['ignore', 'pipe', 'inherit'],
});
server.stdout.on('data', (d) => process.stdout.write(String(d).replace(/^/gm, '  ')));
let up = false;
for (let i = 0; i < 40 && !up; i++) {
  await sleep(250);
  try {
    up = (await fetch(`http://localhost:${PORT}/api/info`)).ok;
  } catch {}
}
if (!up) fail('Mission Control did not start.');
const url = `http://localhost:${PORT}/#plan`;
say(`Mission Control: ${url}`);
if (!args.includes('--no-open')) {
  if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
}
say('Ready. Plan → Upload → Pre-flight → Start. Live tab → "Cut 15 s" for the link-loss demo. Ctrl+C to stop.');

// ---------------------------------------------------------------- cleanup
let stopping = false;
const stop = () => {
  if (stopping) return;
  stopping = true;
  say('Stopping Mission Control and PX4…');
  server.kill();
  try {
    execFileSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });
  } catch {}
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
server.on('exit', (code) => {
  if (!stopping) {
    console.error(`[demo:sitl] Mission Control exited (code ${code}).`);
    stop();
  }
});
