// UI behaviour under the other configurations (no hardware): direct control on, emergency off,
// mavlink with no radio, rosbridge with no Pi.
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { launch, sleep, assertPortFree } from './cdp.mjs';

import { fileURLToPath } from 'url';
const mcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(mcDir, 'e2e', 'out');
fs.mkdirSync(outDir, { recursive: true });
const results = [];
let step = '';
const check = (name, ok, detail = '') => {
  results.push({ step, name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${step}] ${name}${detail ? ` — ${detail}` : ''}`);
};

async function withServer(env, port, fn) {
  const server = spawn(process.execPath, ['index.js'], {
    cwd: path.join(mcDir, 'server'),
    env: { ...process.env, PORT: String(port), ERSDS_FLIGHTS_DIR: path.join(outDir, `flights-${port}`), ...env },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`http://localhost:${port}/api/info`)).ok) break;
    } catch {}
    await sleep(200);
  }
  const b = await launch({ port: 9400 + (port % 100) });
  try {
    await fn(b, `http://localhost:${port}`);
  } catch (e) {
    check('UNEXPECTED ERROR', false, e.message);
    await b.screenshot(path.join(outDir, `error-${step}.png`)).catch(() => {});
  } finally {
    const probs = b.problems;
    check('no JS exceptions', !probs.some((p) => /EXCEPTION/.test(p)), probs.filter((p) => /EXCEPTION/.test(p)).slice(0, 3).join(' || '));
    await b.close();
    server.kill();
  }
}
const txt = (b) => b.eval('return document.body.innerText');
const cmd = (base, c) =>
  new Promise((resolve) => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
    ws.onopen = () => ws.send(JSON.stringify({ id: 'x', cmd: c }));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === 'ack') {
        ws.close();
        resolve(m);
      }
    };
  });

// ---------------------------------------------------------------- direct control ON (sim)
for (const p of [4611, 4612, 4613, 4614, 4615]) await assertPortFree(p);

step = 'direct-control';
await withServer({ ENABLE_DIRECT_CONTROL: 'true', SIM_SPEED: '4' }, 4611, async (b, base) => {
  await b.goto(`${base}/#live`);
  await b.waitFor(`return /direct control/i.test(document.body.innerText)`, 8000, 'direct panel');
  check('direct control panel + DIRECT CONTROL ON badge', (await txt(b)).includes('DIRECT CONTROL ON'));
  await b.clickText('Arm', 'button');
  await b.waitFor(`return document.querySelector('.topbar').innerText.includes('ARMED') && !document.querySelector('.topbar').innerText.includes('DISARMED')`, 5000, 'armed');
  check('Arm works', true);
  await b.clickText('Takeoff', 'button');
  await b.waitFor(`return document.querySelector('.topbar').innerText.includes('AUTO_LOITER')`, 15000, 'takeoff then loiter');
  check('Takeoff climbs then holds (AUTO_LOITER)', true);
  check('Disarm disabled in flight', await b.eval(`return [...document.querySelectorAll('button')].find(x=>x.textContent==='Disarm').disabled`));
  await b.clickText('Land now', 'button');
  await b.clickText('Click again: LAND HERE', 'button');
  await b.waitFor(`return document.querySelector('.topbar').innerText.includes('DISARMED')`, 20000, 'landed');
  check('Land (two clicks) lands and disarms', true);
  await b.screenshot(path.join(outDir, 'c1_direct.png'));
});

// ---------------------------------------------------------------- emergency commands OFF (sim)
step = 'emergency-off';
await withServer({ ENABLE_EMERGENCY_CMDS: 'false', ENABLE_DIRECT_CONTROL: 'true' }, 4612, async (b, base) => {
  await b.goto(`${base}/#live`);
  await b.waitFor(`return !!document.querySelector('.topbar')`, 8000);
  await b.clickText('Arm', 'button');
  await b.waitFor(`return !!document.querySelector('.banner.amber')`, 5000, 'amber banner');
  check('armed: amber banner says emergency commands disabled, use RC', (await b.eval(`return document.querySelector('.banner.amber').innerText`)).includes('RC transmitter'));
  check('no RTL/Land buttons', !(await txt(b)).includes('Return home (RTL)'));
  const r = await cmd(base, 'rtl');
  check('server refuses rtl even if sent directly', !r.ok && /ENABLE_EMERGENCY_CMDS/.test(r.message), r.message);
  await b.screenshot(path.join(outDir, 'c2_emergency_off.png'));
});

// ---------------------------------------------------------------- default policy: direct commands refused by the server
step = 'default-policy';
await withServer({}, 4613, async (b, base) => {
  await b.goto(`${base}/#live`);
  await b.waitFor(`return !!document.querySelector('.topbar')`, 8000);
  check('no direct control panel by default', !/direct control/i.test(await txt(b)));
  const r = await cmd(base, 'arm');
  check('server refuses arm sent by hand', !r.ok && /ENABLE_DIRECT_CONTROL/.test(r.message), r.message);
});

// ---------------------------------------------------------------- mavlink, no radio
step = 'mavlink-no-radio';
await withServer({ SOURCE: 'mavlink', MAVLINK: 'serial:COM42:57600' }, 4614, async (b, base) => {
  await b.goto(`${base}/#preflight`);
  await b.waitFor(`return !!document.querySelector('.topbar')`, 8000);
  await sleep(1500);
  const t = await txt(b);
  check('header: waiting for data, NOT VALIDATED badge', t.includes('waiting for data') && t.includes('NOT VALIDATED'));
  check('no false red banner before first contact', !(await b.eval(`return !!document.querySelector('.banner.red')`)));
  check('Start explained as unavailable (read-only)', t.includes('MAVLink is read-only'));
  check('thermal, FPGA, mission_manager and RC items marked unknown, not failed', (await b.eval(`return document.querySelectorAll('.checklist li.unknown').length`)) === 4);
  check('serial error visible in the event log', t.includes('COM42'));
  await b.screenshot(path.join(outDir, 'c3_mavlink.png'));
  await b.goto(`${base}/#live`);
  await sleep(800);
  check('live tab: mission state not visible over MAVLink', (await txt(b)).includes('not visible over MAVLink'));
});

// ---------------------------------------------------------------- rosbridge, no Pi
step = 'rosbridge-no-pi';
await withServer({ SOURCE: 'rosbridge', ROSBRIDGE_URL: 'ws://127.0.0.1:9999' }, 4615, async (b, base) => {
  await b.goto(`${base}/#preflight`);
  await b.waitFor(`return !!document.querySelector('.topbar')`, 8000);
  await sleep(3000);
  const t = await txt(b);
  check('header: rosbridge waiting for data + NOT VALIDATED', t.includes('rosbridge (Pi) · waiting for data') && t.includes('NOT VALIDATED'));
  check('Start locked (link item red)', await b.eval(`return [...document.querySelectorAll('button')].find(e=>e.textContent==='Start mission')?.disabled === true`));
  check('event log says how to start rosbridge on the Pi', t.includes('rosbridge_websocket_launch'));
  check('plan preview still works without the Pi (local planner)', await (async () => {
    await b.clickText('1 · Plan');
    check('no default area from mission.yaml placeholder zeros', (await b.eval('return document.querySelectorAll(".wplist li").length')) === 0);
    for (const [x, y] of [[0.4, 0.3], [0.6, 0.3], [0.6, 0.6]]) await b.clickMap(x, y);
    await sleep(1500);
    const previewOk = (await txt(b)).includes('Search path') && (await txt(b)).includes('home unknown');
    await b.clickText('Upload mission', 'button');
    await sleep(1200);
    check('upload without the Pi is refused: no link', (await txt(b)).includes('No link to the drone'));
    return previewOk;
  })());
  await b.clickText('2 · Pre-flight');
  await sleep(800);
  check('mission not uploaded: Start stays locked', (await txt(b)).includes('not uploaded'));
  await b.screenshot(path.join(outDir, 'c4_rosbridge.png'));
});

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
fs.writeFileSync(path.join(outDir, 'results-configs.json'), JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
