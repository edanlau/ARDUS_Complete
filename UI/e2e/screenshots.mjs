// Clean screenshots for presentations: one simulated mission (PX4 SITL home, as in mission_sim.yaml),
// captured at the key moments. Run: npm run build && npm run screenshots
// Output: screenshots/ (not committed). Set SHOTS_ONLY=plan to stop after the Plan shot.
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { launch, sleep, assertPortFree } from './cdp.mjs';

const mcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(mcDir, 'screenshots');
const flightsDir = path.join(outDir, '.flights');
const PORT = 4560;
const BASE = `http://localhost:${PORT}`;
const W = Number(process.env.SHOTS_WIDTH || 1920);
const H = Number(process.env.SHOTS_HEIGHT || 1080);
fs.rmSync(flightsDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

await assertPortFree(PORT);
const server = spawn(process.execPath, ['index.js'], {
  cwd: path.join(mcDir, 'server'),
  env: { ...process.env, PORT: String(PORT), SIM_SITE: process.env.SIM_SITE || 'sitl', SIM_SPEED: '3', ERSDS_FLIGHTS_DIR: flightsDir },
  stdio: 'ignore',
});
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(`${BASE}/api/info`)).ok) break;
  } catch {}
  await sleep(200);
}

const b = await launch({ width: W, height: H, port: 9560 });
await b.viewport(W, H);
const shot = async (name) => {
  await sleep(1500); // let map tiles finish loading
  await b.screenshot(path.join(outDir, `${name}.png`));
  console.log(`saved screenshots/${name}.png`);
};
const state = () => b.eval(`return document.querySelector('.stepper li.cur')?.textContent`);

try {
  // 1 · Plan: default area, spacing, first-victim drop, uploaded
  await b.goto(`${BASE}/#plan`);
  await b.waitFor(`return !!document.querySelector('.topbar')`, 10000);
  await b.clickText('Use default area');
  await b.clickText('First victim', 'button');
  await b.setInput('input[type=number][step="0.5"]', 13); // more tracks than the default 17 m: reads better on a slide
  await sleep(1200);
  await b.clickText('Upload mission', 'button');
  await b.waitFor(`return document.body.innerText.includes('waypoints ready')`, 5000);
  await shot('1_plan_uploaded');
  if (process.env.SHOTS_ONLY === 'plan') throw new Error('stop');

  // 2 · Pre-flight: everything green, READY
  await b.clickText('2 · Pre-flight');
  await sleep(1200);
  await b.eval(`document.querySelector('.check.big input').click(); return true`);
  await shot('2_preflight_ready');

  // 3 · Live: searching, first target confirmed and payload dropped over it
  await b.clickText('Start mission', 'button');
  await b.waitFor(`return location.hash==='#live'`, 5000);
  await b.waitFor(`return document.body.innerText.includes('Payload released')`, 90000, 'payload release');
  await b.waitFor(`return document.querySelector('.stepper li.cur')?.textContent==='SEARCH'`, 20000);
  await sleep(3000);
  await b.eval(`document.querySelector('.targets li')?.click(); return true`);
  await shot('3_live_search');

  // 4 · Link lost
  await b.clickText('Cut 15 s', 'button');
  await b.waitFor(`return !!document.querySelector('.banner.red')`, 8000, 'link-lost banner');
  await sleep(3000);
  await shot('4_link_lost');

  // 5 · Review after landing
  await b.waitFor(`return document.querySelector('.stepper li.cur')?.textContent==='COMPLETE'`, 120000, 'COMPLETE');
  await b.clickText('4 · Review');
  await b.waitFor(`return document.body.innerText.includes('Download flight file')`, 8000);
  await b.eval(`document.querySelector('.targets li')?.click(); return true`);
  await b.waitFor(`const i=document.querySelector('.targets li.sel img.snap'); return i && i.complete && i.naturalWidth > 0`, 5000, 'snapshot image loaded');
  await shot('5_review');

  // 6 · Report, full page
  const report = await b.eval(`return [...document.querySelectorAll('a.btn')].find(a=>a.textContent.includes('Mission report')).href`);
  await b.viewport(1100, 2000);
  await b.goto(report);
  await sleep(800);
  const h = await b.eval(`return document.documentElement.scrollHeight`);
  await b.viewport(1100, Math.min(h + 20, 4000));
  await shot('6_report');
  console.log(`\nDone: ${outDir}`);
} catch (e) {
  if (e.message !== 'stop') {
    console.error('Screenshot run failed:', e.message);
    process.exitCode = 1;
  }
} finally {
  await b.close();
  server.kill();
  fs.rmSync(flightsDir, { recursive: true, force: true });
}
