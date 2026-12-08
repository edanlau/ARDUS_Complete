// npm run demo:video — the backup demo video (about 3 min, 1920x1080), with captions.
//   Part 1: built-in simulator, full UI flow
//   Part 2: the real PX4 autopilot (PX4 SITL in Docker): upload, PX4 flies the survey,
//           live telemetry link loss (PX4 keeps flying), RTL from the UI accepted by PX4
//   Part 3: post-flight review
// Needs Docker (PX4 SITL) and a built client. Output: demo-video/ARDUS_mission_control_demo.mp4
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { launch, sleep, assertPortFree } from './cdp.mjs';
import { startRecording } from './recorder.mjs';

const mcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(mcDir, 'demo-video');
fs.mkdirSync(outDir, { recursive: true });
const IMAGE = process.env.PX4_IMAGE || 'px4io/px4-sitl:v1.18.0';
const CONTAINER = 'ardus-px4-sitl';
const SIM_PORT = 4601;
const SITL_PORT = 4602;
const docker = (...a) => spawnSync('docker', a, { encoding: 'utf8' });
const tilesOnline = process.env.TILES_ONLINE || 'false';

function startServer(port, env) {
  const p = spawn(process.execPath, ['index.js'], {
    cwd: path.join(mcDir, 'server'),
    env: { ...process.env, PORT: String(port), TILES_ONLINE: tilesOnline, ...env },
    stdio: 'ignore',
  });
  return p;
}
async function waitHttp(port) {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`http://localhost:${port}/api/info`)).ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`server on ${port} did not start`);
}

await assertPortFree(SIM_PORT);
await assertPortFree(SITL_PORT);
for (const d of ['video_flights_sim', 'video_flights_sitl']) fs.rmSync(path.join(outDir, d), { recursive: true, force: true });

// PX4 SITL, fresh
docker('rm', '-f', CONTAINER);
docker('rm', '-f', 'px4sitl');
if (docker('run', '-dit', '--name', CONTAINER, '-e', 'PX4_SIM_SPEED_FACTOR=3', IMAGE).status !== 0) throw new Error('cannot start PX4 SITL (is Docker running?)');
for (let i = 0; i < 60; i++) {
  await sleep(500);
  if (/Ready for takeoff/.test(docker('logs', CONTAINER).stdout)) break;
}
docker('exec', CONTAINER, 'sh', '-c', 'cd /root && /opt/px4/bin/px4-param set SIM_BAT_DRAIN 1800'); // realistic battery (default: 50 % in 60 s)

const simServer = startServer(SIM_PORT, { SOURCE: 'sim', SIM_SPEED: '4', ERSDS_FLIGHTS_DIR: path.join(outDir, 'video_flights_sim') });
const sitlServer = startServer(SITL_PORT, { SOURCE: 'sitl', ENABLE_EMERGENCY_CMDS: 'true', PX4_LABEL: 'PX4 SITL v1.18.0', ERSDS_FLIGHTS_DIR: path.join(outDir, 'video_flights_sitl') });
await waitHttp(SIM_PORT);
await waitHttp(SITL_PORT);

let b = await launch({ width: 1920, height: 1080, port: 9601 });
await b.viewport(1920, 1080);

// ---------------------------------------------------------------- captions and click highlight
const CAPTION_CSS = `#demo-cap{position:fixed;left:50%;bottom:130px;transform:translateX(-50%);z-index:99999;max-width:1300px;
  background:rgba(8,13,24,.92);color:#fff;border:1px solid #38bdf8;border-radius:12px;padding:14px 22px;
  font:600 22px/1.35 system-ui,sans-serif;text-align:center;box-shadow:0 8px 30px rgba(0,0,0,.5)}
  #demo-cap small{display:block;font-weight:400;font-size:17px;color:#9fb3cf;margin-top:4px}
  #demo-tag{position:fixed;right:18px;bottom:122px;z-index:99999;background:#0c4a6e;color:#e0f2fe;border-radius:8px;padding:6px 12px;font:700 15px system-ui}
  .demo-flash{outline:4px solid #fbbf24 !important;outline-offset:2px;transition:outline .2s}`;
async function caption(title, sub = '', tag = null) {
  await b.eval(`
    if (!document.getElementById('demo-css')) { const s=document.createElement('style'); s.id='demo-css'; s.textContent=${JSON.stringify(CAPTION_CSS)}; document.head.appendChild(s); }
    let c=document.getElementById('demo-cap'); if(!c){c=document.createElement('div');c.id='demo-cap';document.body.appendChild(c);}
    c.innerHTML=${JSON.stringify(title)} + (${JSON.stringify(sub)} ? '<small>'+${JSON.stringify(sub)}+'</small>' : '');
    let t=document.getElementById('demo-tag'); if(!t){t=document.createElement('div');t.id='demo-tag';document.body.appendChild(t);}
    t.textContent=${JSON.stringify(tag || '')}; t.style.display=${JSON.stringify(tag ? 'block' : 'none')};
    return true;`);
}
async function press(text, selector = 'button, a, li, label') {
  await b.eval(`const el=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.textContent.includes(${JSON.stringify(text)}));
    if(el){el.classList.add('demo-flash'); setTimeout(()=>el.classList.remove('demo-flash'),900);} return !!el;`);
  await sleep(700);
  await b.clickText(text, selector);
}
const state = () => b.eval(`return document.querySelector('.stepper li.cur')?.textContent || ''`);
const waitState = (s, ms) => b.waitFor(`return document.querySelector('.stepper li.cur')?.textContent===${JSON.stringify(s)}`, ms, s);

// Two browser sessions (simulator, then PX4 SITL) recorded separately and joined at the end:
// switching origin inside one session can stall the DevTools protocol.
const part1 = path.join(outDir, 'part1_simulator.mp4');
const part2 = path.join(outDir, 'part2_px4_sitl.mp4');
const finalFile = path.join(outDir, 'ARDUS_mission_control_demo.mp4');
let rec = await startRecording(b, part1);
let ok = false;
try {
  // ================================================================ title
  await b.goto(`http://localhost:${SIM_PORT}/#plan`);
  await b.waitFor(`return !!document.querySelector('.topbar')`, 10000);
  await caption('ARDUS Mission Control — ground station for an autonomous search-and-rescue drone', 'Azzam El Kettani · CEG 4912 Group 11 · Part 1: built-in simulator of our ROS 2 stack', 'PART 1 · SIMULATOR');
  await sleep(4500);

  // ================================================================ part 1: simulator
  await press('Use default area');
  await caption('1 · Plan: search area, altitude and line spacing', 'Spacing comes from the thermal camera footprint (cameras.yaml). Same limits as the drone: max 500 m from home.', 'PART 1 · SIMULATOR');
  await press('First victim', 'button');
  await sleep(1500);
  await press('Upload mission', 'button');
  await b.waitFor(`return document.body.innerText.includes('waypoints ready')`, 5000);
  await caption('Upload → the drone side validates the plan and answers "waypoints ready"', 'Header ground state: UPLOADED (midterm Figure 7)', 'PART 1 · SIMULATOR');
  await sleep(3500);
  await press('2 · Pre-flight');
  await caption('2 · Pre-flight: live checklist; Start stays locked until everything is green', 'Battery, PX4 health, position estimate, camera + FPGA, thermal, RC link, mission uploaded, field checks', 'PART 1 · SIMULATOR');
  await sleep(3500);
  await press('All field checks done', 'label');
  await sleep(1500);
  await press('Start mission', 'button');
  await b.waitFor(`return location.hash==='#live'`, 5000);
  await caption('3 · Live: the UI only watches — the drone flies the mission on its own', 'Mission state from mission_manager, targets from the perception pipeline (simulated), data age on every value', 'PART 1 · SIMULATOR');
  await b.waitFor(`return document.querySelectorAll('.targets li').length >= 2`, 60000, 'two targets');
  await caption('A person is found: thermal + visible, position ± 1 m. The payload is dropped over the first victim (simulated).', '', 'PART 1 · SIMULATOR');
  await sleep(5000);

  // ================================================================ part 2: PX4 SITL
  await rec.stop();
  await b.close();
  b = await launch({ width: 1920, height: 1080, port: 9602 });
  await b.viewport(1920, 1080);
  await b.goto(`http://localhost:${SITL_PORT}/#plan`);
  rec = await startRecording(b, part2);
  await b.waitFor(`return document.body.innerText.includes('PX4 SITL')`, 15000);
  await b.waitFor(`return !!document.querySelector('.conn.ok')`, 15000, 'PX4 link');
  await caption('Part 2 — the REAL PX4 autopilot (PX4 SITL v1.18) instead of our simulator', 'Same UI, unchanged. Telemetry is the read-only MAVLink link that will listen to the drone\'s radio.', 'PART 2 · REAL PX4 (SITL)');
  await sleep(5000);
  await press('Use default area');
  await press('Upload mission', 'button');
  await b.waitFor(`return document.body.innerText.includes('waypoints ready')`, 8000);
  await press('2 · Pre-flight');
  await sleep(1200);
  await press('All field checks done', 'label');
  await caption('Pre-flight values now come from PX4 itself: GPS fix, battery, pre-arm checks', 'Unknown items (grey) cannot be checked over this link yet', 'PART 2 · REAL PX4 (SITL)');
  await sleep(3500);
  await press('Start mission', 'button');
  await b.waitFor(`return location.hash==='#live'`, 8000);
  await caption('Start → the mission is uploaded to PX4, which arms, takes off and flies the lawnmower pattern', 'A stand-in for our mission_manager (still a stub) talks to PX4 on the companion link, like the Pi will', 'PART 2 · REAL PX4 (SITL)');
  await waitState('SEARCH', 40000);
  await sleep(6000);

  await caption('Highlight: the telemetry link is lost', 'Mission Control drops every packet from PX4 for 15 s — like the radio going out of range', 'PART 2 · REAL PX4 (SITL)');
  await sleep(2500);
  await press('Cut 15 s', 'button');
  await b.waitFor(`return !!document.querySelector('.banner.red')`, 8000, 'link-lost banner');
  await caption('Red banner and counter, every value greyed with its age, last known position on the map', 'Emergency buttons disabled: no link to send on — the RC pilot and PX4 failsafes are in charge. The UI sends nothing.', 'PART 2 · REAL PX4 (SITL)');
  await b.waitFor(`return !document.querySelector('.banner.red')`, 25000, 'link back');
  await caption('Link back: PX4 kept flying the whole time — the drone has moved on', 'Losing the UI never interrupts the mission (requirement NF6)', 'PART 2 · REAL PX4 (SITL)');
  await sleep(5000);

  await caption('Emergency: Return home — two clicks so a stray tap cannot trigger it', '', 'PART 2 · REAL PX4 (SITL)');
  await press('Return home (RTL)', 'button');
  await sleep(1200);
  await press('Click again: RETURN HOME', 'button');
  await b.waitFor(`return document.body.innerText.includes('RTL accepted by PX4')`, 8000, 'RTL ack');
  await caption('PX4 accepted RTL: it flies home and lands on its own', 'mission_manager stand-in sees PX4 leave the mission and reports RETURN', 'PART 2 · REAL PX4 (SITL)');
  await waitState('COMPLETE', 90000);
  await sleep(2000);

  // ================================================================ part 3: review
  await press('4 · Review');
  await b.waitFor(`return document.body.innerText.includes('Download flight file')`, 10000);
  await caption('4 · Review: the map stored on board — flown track, ground covered, people found', 'Works with no link at all; printable report and CSV for the rescue team', 'PART 3 · REVIEW');
  await b.eval(`document.querySelector('.targets li')?.click(); return true`);
  await sleep(6000);
  await caption('ARDUS Mission Control — validated against the real PX4 autopilot (SITL)', 'Real drone integration: next semester. Source and tests: ERSDS/mission_control', '');
  await sleep(4000);
  ok = true;
} catch (e) {
  console.error('demo video failed:', e.message);
  await b.screenshot(path.join(outDir, 'error.png')).catch(() => {});
} finally {
  await rec.stop().catch(() => {});
  await b.close().catch(() => {});
  simServer.kill();
  sitlServer.kill();
  docker('rm', '-f', CONTAINER);
}
if (ok) {
  fs.writeFileSync(path.join(outDir, 'parts.txt'), `file 'part1_simulator.mp4'
file 'part2_px4_sitl.mp4'
`);
  const j = spawnSync('docker', ['run', '--rm', '-v', `${outDir}:/v`, '--entrypoint', 'ffmpeg', 'linuxserver/ffmpeg:latest', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', '/v/parts.txt', '-c', 'copy', '-movflags', '+faststart', '/v/ARDUS_mission_control_demo.mp4'], { encoding: 'utf8' });
  if (j.status !== 0) {
    console.error('concat failed:', j.stderr);
    ok = false;
  } else for (const f of [part1, part2, path.join(outDir, 'parts.txt')]) fs.rmSync(f, { force: true });
}
console.log(ok ? `Video: ${finalFile}` : 'FAILED (see demo-video/error.png)');
process.exit(ok ? 0 : 1);
