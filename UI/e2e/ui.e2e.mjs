// End-to-end UI test: drives a real (headless) Edge through the four tabs, against the simulator.
// Run with: npm run test:ui (needs a built client: npm run build). Screenshots and results go to e2e/out/.
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { launch, sleep, assertPortFree } from './cdp.mjs';

import { fileURLToPath } from 'url';
const mcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(mcDir, 'e2e', 'out');
fs.mkdirSync(outDir, { recursive: true });
const PORT = 4500;
const BASE = `http://localhost:${PORT}`;
const flightsDir = path.join(outDir, 'flights');
fs.rmSync(flightsDir, { recursive: true, force: true });

const results = [];
let problemsBeforeKill = Infinity;
let step = '';
function check(name, ok, detail = '') {
  results.push({ step, name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${step}] ${name}${detail ? ` — ${detail}` : ''}`);
}

let server;
function startServer() {
  server = spawn(process.execPath, ['index.js'], {
    cwd: path.join(mcDir, 'server'),
    env: { ...process.env, PORT: String(PORT), SIM_SPEED: '3', ERSDS_FLIGHTS_DIR: flightsDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', () => {});
  server.stderr.on('data', (d) => console.log('server stderr:', String(d).trim()));
}
async function waitServer() {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/api/info`)).ok) return;
    } catch {}
    await sleep(200);
  }
  throw new Error('server did not start');
}

await assertPortFree(PORT);
startServer();
await waitServer();
const b = await launch({ width: 1600, height: 1000 });
const shot = (n) => b.screenshot(path.join(outDir, `${n}.png`));
const text = () => b.eval('return document.body.innerText');

try {
  // ------------------------------------------------------------------ boot
  step = 'boot';
  await b.goto(`${BASE}/#plan`);
  await b.waitFor(`return !!document.querySelector('.topbar')`, 10000, 'app loaded');
  check('app loads and shows header', true);
  check('source shown as sim', (await text()).includes('Simulator · connected'));

  // ------------------------------------------------------------------ plan
  step = 'plan';
  await b.clickText('Clear');
  check('clear removes all corners', (await b.eval(`return document.querySelectorAll('.wplist li').length`)) === 0);
  check('ground phase IDLE with no plan', (await b.eval(`return document.querySelector('.topbar').innerText`)).includes('IDLE'));
  for (const [x, y] of [[0.4, 0.3], [0.65, 0.3], [0.65, 0.6], [0.4, 0.6]]) await b.clickMap(x, y);
  const corners = await b.eval(`return document.querySelectorAll('.wplist li').length`);
  check('4 map clicks add 4 corners', corners === 4, `${corners} corners`);
  check('ground phase PLANNING once drawn', (await b.eval(`return document.querySelector('.topbar').innerText`)).includes('PLANNING'));
  await b.waitFor(`return document.body.innerText.includes('Search path')`, 5000, 'plan preview');
  const SPACING = 'input[type=number][step="0.5"]';
  const spacingVal = () => b.eval(`return Number(document.querySelector('input[type=number][step="0.5"]').value)`);
  const waypointsVal = () => b.eval(`return Number([...document.querySelectorAll('.stat')].find(s=>s.textContent.includes('Waypoints'))?.querySelector('.stat-value').textContent)`);
  const spacing20 = await spacingVal();
  await b.setInput('input[type=number]', 30);
  await sleep(800);
  const spacing30 = await spacingVal();
  check('altitude 20 -> 30 m widens line spacing (FR1)', spacing30 > spacing20, `${spacing20} -> ${spacing30} m`);
  const wp30 = await waypointsVal();
  await b.setInput(SPACING, 10);
  await sleep(900);
  const wp10 = await waypointsVal();
  check('setting spacing to 10 m adds tracks (FR1 "set line spacing")', wp10 > wp30, `${wp30} -> ${wp10} waypoints`);
  const wpLines = await b.eval(`return document.querySelectorAll('.leaflet-overlay-pane path').length`);
  check('lawnmower preview drawn on the map', wpLines >= 2, `${wpLines} paths`);
  await b.clickText('Chosen point', 'button');
  await b.clickMap(0.5, 0.45);
  check('drop point set (FR2)', (await text()).includes('Drop at'));
  check('drop marker on map', await b.eval(`return !!document.querySelector('.drop-pin')`));
  await b.clickText('First victim', 'button');
  check('"first victim" drop mode (wireframe)', (await text()).includes('Drop over the first person confirmed'));
  check('drop marker hidden until released', !(await b.eval(`return !!document.querySelector('.drop-pin')`)));
  await b.clickText('Use default area');
  await b.setInput('input[type=number]', 20);
  await sleep(300);
  await b.setInput(SPACING, 17);
  await sleep(900);
  check('default area restored (4 corners)', (await b.eval(`return document.querySelectorAll('.wplist li').length`)) === 4);

  // far area: zoom out, add a corner far away; preview flags it and the upload is refused
  step = 'plan-limit';
  for (let i = 0; i < 5; i++) {
    await b.eval(`document.querySelector('.leaflet-control-zoom-out').click(); return true`);
    await sleep(300);
  }
  await sleep(800);
  await b.clickMap(0.97, 0.05);
  await sleep(1200);
  const farAlert = await b.eval(`return !![...document.querySelectorAll('.stat.alert')].find(s=>s.textContent.includes('Farthest corner'))`);
  const farText = await b.eval(`return [...document.querySelectorAll('.stat')].find(s=>s.textContent.includes('Farthest corner'))?.textContent`);
  check('corner > 500 m from home flagged red', farAlert, farText);
  await b.clickText('Upload mission', 'button');
  await b.waitFor(`return document.body.innerText.includes('Upload refused')`, 5000, 'upload refused');
  check('upload of a too-far area is refused with the reason', (await text()).includes('max_distance_from_home_m'));
  await shot('02_plan_far_corner');
  await b.clickText('Undo corner');
  await sleep(800);
  check('undo removes the far corner', (await b.eval(`return document.querySelectorAll('.wplist li').length`)) === 4);

  // upload (midterm Fig. 6: "upload mission" -> "ack: waypoints ready")
  step = 'upload';
  await b.clickText('Upload mission', 'button');
  await b.waitFor(`return document.body.innerText.includes('waypoints ready')`, 5000, 'upload ack');
  check('upload acknowledged: waypoints ready', true);
  check('ground phase UPLOADED (Fig. 7)', (await b.eval(`return document.querySelector('.topbar').innerText`)).includes('UPLOADED'));
  await shot('01_plan');
  await b.setInput('input[type=number]', 25);
  await sleep(500);
  check('editing after upload warns "plan changed"', (await text()).includes('plan changed since the last upload'));
  await b.setInput('input[type=number]', 20);
  await sleep(500);
  check('back to the uploaded values: uploaded again', (await text()).includes('waypoints ready'));

  // ------------------------------------------------------------------ preflight
  step = 'preflight';
  await b.clickText('2 · Pre-flight');
  await sleep(1500);
  const fails = await b.eval(`return [...document.querySelectorAll('.checklist li.fail .cl-label')].map(e=>e.textContent)`);
  check('only the field checks are red', fails.length === 1 && /Field checks/.test(fails[0]), JSON.stringify(fails));
  const labels = await b.eval(`return [...document.querySelectorAll('.checklist .cl-label')].map(e=>e.textContent).join(' | ')`);
  check('wireframe items present: battery, PX4, position estimate, camera+FPGA, thermal, RC link', ['Flight battery', 'PX4 status', 'Position estimate', 'FPGA', 'Thermal camera', 'RC link', 'Mission uploaded'].every((k) => labels.includes(k)), labels);
  check('Start is locked', await b.eval(`return [...document.querySelectorAll('button')].find(e=>e.textContent==='Start mission').disabled`));
  await shot('03_preflight_locked');
  await b.eval(`document.querySelector('.check.big input').click(); return true`);
  await sleep(400);
  check('Start unlocks after field checks', await b.eval(`return ![...document.querySelectorAll('button')].find(e=>e.textContent==='Start mission').disabled`));
  check('tab badge says ready', await b.eval(`return document.querySelector('.tabs .count.ok')?.textContent==='ready'`));
  check('ground phase READY', (await b.eval(`return document.querySelector('.topbar').innerText`)).includes('READY'));
  await b.clickText('Start mission', 'button');
  await b.waitFor(`return location.hash==='#live'`, 5000, 'switch to Live after Start');
  check('Start switches to the Live tab', true);

  // ------------------------------------------------------------------ live
  step = 'live';
  await b.waitFor(`return document.body.innerText.includes('Return home (RTL)')`, 15000, 'emergency bar');
  check('emergency bar visible once armed', true);
  await b.waitFor(`return document.querySelector('.stepper li.cur')?.textContent==='SEARCH'`, 30000, 'SEARCH state');
  check('stepper reaches SEARCH', true);
  check('header shows OFFBOARD + ARMED', /OFFBOARD[\s\S]*ARMED/.test(await b.eval(`return document.querySelector('.topbar').innerText`)));
  const ages = await b.eval(`return [...document.querySelectorAll('.card .age')].map(e=>e.textContent)`);
  check('every card shows a data age', ages.length >= 5 && ages.every((a) => /ago/.test(a)), ages.join(' | '));
  check('no card stale while link is up', (await b.eval(`return document.querySelectorAll('.card.is-stale').length`)) === 0);
  await b.waitFor(`return document.querySelectorAll('.targets li').length>0`, 40000, 'first target');
  check('a target appears in the list', true);
  await b.eval(`document.querySelector('.targets li').click(); return true`);
  check('clicking a target selects it', await b.eval(`return !!document.querySelector('.targets li.sel')`));
  check('target marker on the map', (await b.eval(`return document.querySelectorAll('.leaflet-interactive').length`)) > 3);
  // two-click RTL: arm then let it expire (must NOT send)
  await b.clickText('Return home (RTL)', 'button');
  check('first RTL click only arms the button', (await text()).includes('Click again: RETURN HOME'));
  await sleep(3500);
  check('RTL confirmation expires after 3 s', !(await text()).includes('Click again: RETURN HOME'));
  check('mission still running (nothing sent)', await b.eval(`return ['SEARCH','INVESTIGATE','TRANSIT'].includes(document.querySelector('.stepper li.cur')?.textContent)`));
  await shot('04_live');

  // ------------------------------------------------------------------ link loss (drone link)
  step = 'link-loss';
  const wpBefore = await b.eval(`return document.querySelector('.topbar').innerText.match(/WP\\s*(\\d+)/)?.[1]`);
  await b.clickText('Cut 15 s', 'button');
  await b.waitFor(`return document.querySelector('.banner.red')?.innerText.includes('Link to the drone lost')`, 6000, 'red banner');
  check('red banner within the timeout', true);
  await sleep(1500);
  const banner = await b.eval(`return document.querySelector('.banner.red').innerText`);
  check('banner has a counter', /lost for \d+ s/.test(banner), banner.slice(0, 50));
  check('cards greyed out', (await b.eval(`return document.querySelectorAll('.card.is-stale').length`)) >= 4);
  check('emergency buttons disabled without link', await b.eval(`return [...document.querySelectorAll('.emergency button')].every(x=>x.disabled)`));
  check('"use the RC" message shown', (await text()).includes('Use the RC transmitter'));
  check('last known position label on map', (await text()).includes('Last known position'));
  check('header link indicator says LINK LOST', (await b.eval(`return document.querySelector('.conn').innerText`)).includes('LINK LOST'));
  await shot('05_link_lost');
  await b.waitFor(`return !document.querySelector('.banner.red')`, 20000, 'link restored');
  check('banner disappears when link returns', true);
  const wpAfter = await b.eval(`return document.querySelector('.topbar').innerText.match(/WP\\s*(\\d+)/)?.[1]`);
  check('drone progressed during the cut', Number(wpAfter) > Number(wpBefore) || (await b.eval(`return ['RETURN','COMPLETE'].includes(document.querySelector('.stepper li.cur')?.textContent)`)), `WP ${wpBefore} -> ${wpAfter}`);

  // ------------------------------------------------------------------ complete + review
  step = 'review';
  await b.waitFor(`return document.querySelector('.stepper li.cur')?.textContent==='COMPLETE'`, 90000, 'COMPLETE');
  check('mission reaches COMPLETE', true);
  check('emergency bar hidden after landing', !(await text()).includes('Return home (RTL)'));
  await b.clickText('4 · Review');
  await b.waitFor(`return document.body.innerText.includes('Download flight file')`, 5000, 'flight auto-opened');
  check('latest flight opens automatically', true);
  check('coverage overlay drawn', await b.waitFor(`return !!document.querySelector('img.coverage-overlay, .leaflet-image-layer')`, 5000));
  const covered = await b.eval(`return [...document.querySelectorAll('.stat')].find(s=>s.textContent.includes('Covered'))?.querySelector('.stat-value').textContent`);
  check('coverage > 90 %', parseFloat(covered) > 90, covered);
  const nTargets = await b.eval(`return document.querySelectorAll('.targets li').length`);
  check('targets listed in review', nTargets >= 3, `${nTargets}`);
  await b.eval(`document.querySelector('.targets li').click(); return true`);
  await b.waitFor(`const i=document.querySelector('.targets li.sel img.snap'); return i && i.complete && i.naturalWidth>0`, 5000, 'snapshot image');
  check('target snapshot image loads', true);
  check('drop point shown in review', await b.eval(`return !!document.querySelector('.drop-pin')`));
  check('payload released over the first victim (event log)', (await text()).includes('Payload released over target T1'));
  check('safety events section present', /safety events/i.test(await text()));
  const links = await b.eval(`return [...document.querySelectorAll('.panel.left a.btn')].map(a=>a.href)`);
  for (const href of links) {
    const r = await fetch(href);
    const body = await r.text();
    check(`download ${new URL(href).pathname.split('/').pop()}`, r.ok && body.length > 50, `${r.status}, ${body.length} bytes`);
  }
  await shot('06_review');
  await b.goto(links.find((l) => l.endsWith('/report')));
  await sleep(800);
  check('report page renders targets table', (await text()).includes('Targets') && (await b.eval(`return document.querySelectorAll('table tr').length`)) > 1);
  check('report states the payload drop', (await text()).includes('Payload: released over target T1'));
  await shot('07_report');

  // ------------------------------------------------------------------ second flight + real emergency RTL
  step = 'second-flight';
  await b.goto(`${BASE}/#preflight`);
  await b.waitFor(`return !!document.querySelector('.checklist')`, 8000);
  await sleep(1500);
  check('field checks must be re-confirmed', !(await b.eval(`return document.querySelector('.check.big input').checked`)));
  check('battery back to 100 %', (await text()).includes('100 %'));
  check('upload was consumed: next flight needs a new upload', (await text()).includes('not uploaded'));
  await b.clickText('1 · Plan');
  await b.clickText('Upload mission', 'button');
  await b.waitFor(`return document.body.innerText.includes('waypoints ready')`, 5000, 're-upload');
  await b.clickText('2 · Pre-flight');
  await sleep(800);
  await b.eval(`document.querySelector('.check.big input').click(); return true`);
  await sleep(300);
  await b.clickText('Start mission', 'button');
  await b.waitFor(`return document.querySelector('.stepper li.cur')?.textContent==='SEARCH'`, 30000, 'SEARCH again');
  await b.clickText('Return home (RTL)', 'button');
  await b.clickText('Click again: RETURN HOME', 'button');
  await b.waitFor(`return document.querySelector('.stepper li.cur')?.textContent==='RETURN'`, 5000, 'RETURN after RTL');
  check('confirmed RTL -> mission RETURN', true);
  check('PX4 mode AUTO_RTL in header', (await b.eval(`return document.querySelector('.topbar').innerText`)).includes('AUTO_RTL'));
  check('RTL ack shown', (await text()).includes('RTL accepted by PX4'));
  check('detail explains the takeover', (await text()).includes('left Offboard'));
  await shot('08_rtl');
  await b.waitFor(`return document.querySelector('.stepper li.cur')?.textContent==='COMPLETE'`, 90000, 'COMPLETE after RTL');
  check('lands and completes after RTL', true);

  // ------------------------------------------------------------------ server loss (UI side)
  step = 'server-loss';
  problemsBeforeKill = b.problems.length;
  server.kill();
  await b.waitFor(`return document.querySelector('.banner.red')?.innerText.includes('server unreachable')`, 6000, 'server banner');
  check('"server unreachable" banner when the server dies', true);
  await sleep(2500);
  check('server banner counter runs', /unreachable for [1-9]\d* s/.test(await b.eval(`return document.querySelector('.banner.red').innerText`)));
  await shot('09_server_lost');
  startServer();
  await waitServer();
  await b.waitFor(`return !document.querySelector('.banner.red')`, 10000, 'reconnect');
  check('UI reconnects on its own when the server returns', true);

  // ------------------------------------------------------------------ tablet layout
  step = 'tablet';
  await b.viewport(1024, 768);
  await b.goto(`${BASE}/#live`);
  await b.waitFor(`return !!document.querySelector('.topbar')`, 8000);
  await sleep(1000);
  const overflow = await b.eval(`return document.documentElement.scrollWidth > window.innerWidth + 2`);
  check('no horizontal overflow at 1024x768', !overflow);
  const mapW = await b.eval(`return document.querySelector('.leaflet-container').getBoundingClientRect().width`);
  check('map still usable at 1024 px', mapW > 300, `${Math.round(mapW)} px wide`);
  await shot('10_tablet');
} catch (e) {
  check('UNEXPECTED ERROR', false, e.message);
  await shot('error').catch(() => {});
} finally {
  step = 'console';
  const before = b.problems.slice(0, problemsBeforeKill);
  const after = b.problems.slice(problemsBeforeKill === Infinity ? b.problems.length : problemsBeforeKill);
  check('no JS exceptions or console errors (normal operation)', before.length === 0, before.slice(0, 5).join(' || '));
  check('after server kill: only reconnect errors, no exceptions', after.every((p) => /WebSocket connection|ERR_CONNECTION/.test(p)), after.filter((p) => !/WebSocket connection|ERR_CONNECTION/.test(p)).slice(0, 3).join(' || '));
  await b.close();
  server.kill();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2));
  process.exit(failed.length ? 1 : 0);
}
