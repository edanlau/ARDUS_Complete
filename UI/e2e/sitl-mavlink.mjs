// T1 against PX4 SITL: the MAVLink source vs PX4's own state, recorded to video.
//
// Needs a running PX4 SITL container (see README "PX4 SITL"):
//   docker run -dit --name px4sitl px4io/px4-sitl:v1.18.0
// Run: npm run build && node e2e/sitl-mavlink.mjs
// Output: e2e/out/sitl/ (video, screenshots, results.json)
//
// Arming and takeoff are done from the PX4 shell, never from the UI (the UI is read-only).
// RTL and Land are sent from the UI with ENABLE_EMERGENCY_CMDS=true: SITL ONLY.
import { spawn, execFile, execFileSync } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { launch, sleep, assertPortFree } from './cdp.mjs';
import { startRecording } from './recorder.mjs';

const mcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(mcDir, 'e2e', 'out', 'sitl');
fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(outDir)) if (/.(png|mp4)$/.test(f)) fs.rmSync(path.join(outDir, f)); // fresh evidence each run
const CONTAINER = process.env.PX4_CONTAINER || 'px4sitl';
const PORT = 4570;
const BASE = `http://localhost:${PORT}`;

const results = [];
let step = '';
const check = (name, ok, detail = '') => {
  results.push({ step, name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${step}] ${name}${detail ? ` — ${detail}` : ''}`);
};

// ---------------------------------------------------------------- PX4 ground truth
// Async on purpose: a blocking call would freeze the screen recorder.
const pexec = promisify(execFile);
const px4 = async (cmd) => {
  try {
    return (await pexec('docker', ['exec', CONTAINER, 'sh', '-c', `cd /root && /opt/px4/bin/px4-${cmd} 2>&1`], { encoding: 'utf8', timeout: 15000 })).stdout;
  } catch (e) {
    return String(e.stdout || e.message);
  }
};
const MODE = { Hold: 'AUTO_LOITER', Takeoff: 'AUTO_TAKEOFF', Return: 'AUTO_RTL', Land: 'AUTO_LAND', Position: 'POSCTL', Altitude: 'ALTCTL', Manual: 'MANUAL', Offboard: 'OFFBOARD', Mission: 'AUTO_MISSION', Stabilized: 'STAB' };
async function truth() {
  const st = await px4('commander status');
  const nav = st.match(/navigation mode: ([^\r\n]+)/)?.[1]?.trim();
  const gp = await px4('listener vehicle_global_position -n 1');
  const bat = await px4('listener battery_status -n 1');
  const num = (txt, key) => Number(txt.match(new RegExp(`\\b${key}: (-?[\\d.]+)`))?.[1]);
  return {
    armed: /\bArmed\b/.test(st) && !/Disarmed/.test(st),
    navRaw: nav,
    nav: MODE[nav] || nav,
    lat: num(gp, 'lat'),
    lon: num(gp, 'lon'),
    batteryRemaining: num(bat, 'remaining'),
  };
}

// ---------------------------------------------------------------- UI snapshot (server WebSocket)
let snap = null;
let events = [];
function watchServer() {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'telemetry') snap = { ...m.data, serverTime: m.serverTime };
    if (m.type === 'event') events.push(m.event.message);
    if (m.type === 'hello') events.push(...m.events.map((ev) => ev.message)); // history logged before we connected
  };
  return ws;
}
const ageMs = (g) => (g ? snap.serverTime - g.t : null);
async function until(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      if (await fn()) return true;
    } catch {}
    await sleep(200);
  }
  throw new Error(`timeout: ${label}`);
}

// ---------------------------------------------------------------- run
await assertPortFree(PORT);
const server = spawn(process.execPath, ['index.js'], {
  cwd: path.join(mcDir, 'server'),
  env: { ...process.env, PORT: String(PORT), SOURCE: 'mavlink', MAVLINK: 'udp:14550', ENABLE_EMERGENCY_CMDS: 'true', ERSDS_FLIGHTS_DIR: path.join(outDir, 'flights') },
  stdio: 'ignore',
});
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(`${BASE}/api/info`)).ok) break;
  } catch {}
  await sleep(200);
}
const sws = watchServer();
const b = await launch({ width: 1920, height: 1080, port: 9570 });
await b.viewport(1920, 1080);
const rec = await startRecording(b, path.join(outDir, 'sitl_mavlink_T1.mp4'));
const shot = (n) => b.screenshot(path.join(outDir, `${n}.png`));
const uiText = () => b.eval('return document.body.innerText');
const clickTwice = async (label, confirm) => {
  await b.clickText(label, 'button');
  await b.clickText(confirm, 'button');
};

try {
  step = 'connect';
  await b.goto(`${BASE}/#live`);
  await until(() => snap?.source?.connected, 15000, 'MAVLink link up');
  check('link up from PX4 SITL over UDP 14550', true);
  await until(() => snap.vehicle.position && snap.vehicle.battery && snap.vehicle.gps && snap.vehicle.status, 10000, 'all groups');
  check('autopilot identified as PX4', events.some((e) => /Autopilot found: PX4/.test(e)));
  check('adapter is passive: nothing sent yet', !events.some((e) => /RTL|LAND/.test(e)));
  await sleep(2000);

  step = 'T1-ground';
  let t = await truth();
  const v = snap.vehicle;
  check('armed state matches PX4', v.status.armed === t.armed, `UI ${v.status.armed} / PX4 ${t.armed}`);
  check('mode matches PX4', v.status.navStateName === t.nav, `UI ${v.status.navStateName} / PX4 "${t.navRaw}"`);
  check('position matches PX4 (< 1 m)', Math.abs(v.position.lat - t.lat) < 1e-5 && Math.abs(v.position.lon - t.lon) < 1e-5, `UI ${v.position.lat.toFixed(6)},${v.position.lon.toFixed(6)} / PX4 ${t.lat},${t.lon}`);
  check('battery matches PX4 (± 2 %)', Math.abs(v.battery.remaining - t.batteryRemaining) <= 0.02, `UI ${v.battery.remaining} / PX4 ${t.batteryRemaining}`);
  check('GPS 3D fix', v.gps.fixType >= 3, `fix ${v.gps.fixType}, ${v.gps.satellites} sats`);
  for (const g of ['status', 'position', 'battery', 'gps']) check(`${g} data fresh (< 2 s)`, ageMs(v[g]) < 2000, `${ageMs(v[g])} ms`);
  check('pre-flight checks reported OK', v.status.preflightOk === true);
  await shot('1_ground');

  step = 'T1-arm-takeoff (from PX4 shell)';
  await px4('commander arm');
  await until(() => snap.vehicle.status.armed, 10000, 'armed in UI');
  t = await truth();
  check('UI shows ARMED when PX4 arms', t.armed && snap.vehicle.status.armed);
  await px4('commander takeoff');
  await until(() => snap.vehicle.status.navStateName === 'AUTO_TAKEOFF', 10000, 'AUTO_TAKEOFF in UI');
  check('UI shows AUTO_TAKEOFF', true);
  await until(() => snap.vehicle.position.altRel > 2, 30000, 'climbing');
  await until(() => snap.vehicle.status.navStateName === 'AUTO_LOITER', 30000, 'loiter after takeoff');
  t = await truth();
  check('mode matches PX4 after takeoff', snap.vehicle.status.navStateName === t.nav, `UI ${snap.vehicle.status.navStateName} / PX4 "${t.navRaw}"`);
  check('altitude shown', snap.vehicle.position.altRel > 2, `${snap.vehicle.position.altRel.toFixed(1)} m`);
  check('emergency bar visible while armed', (await uiText()).includes('Return home (RTL)'));
  await shot('2_airborne');

  step = 'RTL from UI';
  await clickTwice('Return home (RTL)', 'Click again: RETURN HOME');
  await until(() => events.some((e) => /RTL (accepted|in progress)/.test(e)), 8000, 'RTL ack');
  check('PX4 acknowledged RTL', true, events.find((e) => /RTL/.test(e)));
  await until(async () => { const x = await truth(); return x.nav === 'AUTO_RTL' || !x.armed; }, 8000, 'PX4 in Return');
  check('PX4 switched to Return', true);
  // The mode arrives with the 1 Hz HEARTBEAT: allow up to 3 s.
  await until(() => snap.vehicle.status.navStateName === 'AUTO_RTL' || !snap.vehicle.status.armed, 3000, 'AUTO_RTL in UI').catch(() => {});
  check('UI shows AUTO_RTL (within 3 s)', snap.vehicle.status.navStateName === 'AUTO_RTL' || !snap.vehicle.status.armed, snap.vehicle.status.navStateName);
  await shot('3_rtl');
  await until(() => !snap.vehicle.status.armed, 90000, 'landed and disarmed after RTL');
  check('lands and disarms after RTL (UI)', !(await truth()).armed);

  step = 'Land from UI';
  await sleep(3000);
  await px4('commander arm');
  await until(() => snap.vehicle.status.armed, 10000, 'armed');
  await px4('commander takeoff');
  await until(() => snap.vehicle.status.navStateName === 'AUTO_LOITER' && snap.vehicle.position.altRel > 2, 40000, 'airborne again');
  await clickTwice('Land now', 'Click again: LAND HERE');
  await until(() => events.some((e) => /LAND (accepted|in progress)/.test(e)), 8000, 'LAND ack');
  check('PX4 acknowledged Land', true);
  await until(async () => { const x = await truth(); return x.nav === 'AUTO_LAND' || !x.armed; }, 8000, 'PX4 in Land');
  check('PX4 switched to Land', true);
  await shot('4_land');
  await until(() => !snap.vehicle.status.armed, 60000, 'disarmed after land');
  check('lands and disarms after Land', true);

  step = 'link loss (SITL paused)';
  const sentBefore = events.filter((e) => /accepted|in progress|no acknowledgement/.test(e)).length;
  execFileSync('docker', ['pause', CONTAINER]);
  await until(() => !snap.source.connected, 8000, 'link lost detected');
  check('link loss detected within the timeout', true);
  await sleep(5000);
  const txt = await uiText();
  check('red banner with counter', /Link to the drone lost for \d+ s/.test(txt));
  check('cards greyed out', (await b.eval(`return document.querySelectorAll('.card.is-stale').length`)) >= 4);
  check('no command sent during the loss', events.filter((e) => /accepted|in progress|no acknowledgement/.test(e)).length === sentBefore);
  await shot('5_link_lost');
  execFileSync('docker', ['unpause', CONTAINER]);
  await until(() => snap.source.connected, 10000, 'link restored');
  check('link restored automatically', events.some((e) => /Link restored/.test(e)));

  step = 'reconnect after PX4 restart';
  execFileSync('docker', ['stop', '-t', '2', CONTAINER]);
  await until(() => !snap.source.connected, 15000, 'link lost when PX4 stops');
  check('PX4 stopped: link lost', true);
  await sleep(3000);
  execFileSync('docker', ['start', CONTAINER]);
  await until(() => snap.source.connected && snap.vehicle.status, 60000, 'reconnected to restarted PX4');
  check('reconnects to a restarted PX4 with no action', true);
  await sleep(3000);
  await shot('6_reconnected');

  step = 'pre-flight view over MAVLink';
  await b.clickText('2 · Pre-flight');
  await sleep(1500);
  const unknown = await b.eval(`return [...document.querySelectorAll('.checklist li.unknown .cl-label')].map(e=>e.textContent)`);
  check('Pi-side items marked unknown over MAVLink', unknown.length >= 3, unknown.join(' | '));
  await shot('7_preflight');
} catch (e) {
  check('UNEXPECTED ERROR', false, e.message);
  await shot('error').catch(() => {});
  try {
    execFileSync('docker', ['unpause', CONTAINER], { stdio: 'ignore' });
  } catch {}
} finally {
  await rec.stop();
  await b.close();
  sws.close();
  server.kill();
  const failed = results.filter((r) => !r.ok);
  fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ px4Image: process.env.PX4_IMAGE || 'px4io/px4-sitl:v1.18.0', results }, null, 2));
  console.log(`\n${results.length - failed.length}/${results.length} checks passed. Video: ${rec.file}`);
  process.exit(failed.length ? 1 : 0);
}
