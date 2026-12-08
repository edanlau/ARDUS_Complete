// Minimal Chrome DevTools Protocol driver for a headless Chromium browser (no dependencies).
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

// Any Chromium browser: BROWSER env var, else Edge, else Chrome/Chromium.
const BROWSER = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/microsoft-edge', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && fs.existsSync(p));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Refuse to start if something already listens on the port (e.g. a server left over from an interrupted run). */
export async function assertPortFree(port) {
  try {
    await fetch(`http://localhost:${port}/api/info`, { signal: AbortSignal.timeout(1000) });
  } catch {
    return;
  }
  console.error(`Port ${port} is already in use (a Mission Control server left running?). Close it and run again.`);
  console.error(`PowerShell: Get-NetTCPConnection -LocalPort ${port} -State Listen | % { Stop-Process -Id $_.OwningProcess }`);
  process.exit(2);
}

export async function launch({ width = 1600, height = 1000, port = 9333 } = {}) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'edgecdp-'));
  if (!BROWSER) throw new Error('No Chromium browser found: set BROWSER=/path/to/chrome');
  // HEADED=1 opens a visible window so you can watch the test click through the UI.
  const mode = process.env.HEADED === '1' ? [] : ['--headless=new', '--disable-gpu', '--hide-scrollbars'];
  const proc = spawn(BROWSER, [...mode, `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore' });
  let targets;
  for (let i = 0; i < 50; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      if (targets.find((t) => t.type === 'page')) break;
    } catch {}
    await sleep(200);
  }
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  const problems = [];
  const listeners = new Map(); // CDP event name -> Set of handlers
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method && listeners.has(m.method)) for (const fn of listeners.get(m.method)) fn(m.params);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`EXCEPTION ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) problems.push(`console.${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/tiles\//.test(m.params.entry.url || '')) problems.push(`log: ${m.params.entry.text} ${m.params.entry.url || ''}`);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const i = ++id;
      // Never hang: a renderer swap can leave a command unanswered.
      const timer = setTimeout(() => {
        pending.delete(i);
        reject(new Error(`${method}: no answer from the browser in 20 s`));
      }, 20000);
      pending.set(i, (m) => {
        clearTimeout(timer);
        m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result);
      });
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');

  const api = {
    problems,
    send,
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
    },
    off(event, fn) {
      listeners.get(event)?.delete(fn);
    },
    async goto(url) {
      await send('Page.navigate', { url });
      await sleep(800);
    },
    async eval(expr) {
      const r = await send('Runtime.evaluate', { expression: `(()=>{${expr}})()`, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(`eval failed: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}\n${expr}`);
      return r.result.value;
    },
    async waitFor(expr, ms = 10000, label = expr) {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        const v = await api.eval(expr).catch(() => null);
        if (v) return v;
        await sleep(150);
      }
      throw new Error(`timeout waiting for: ${label}`);
    },
    async clickText(text, selector = 'button, a, li, label') {
      const ok = await api.eval(`const els=[...document.querySelectorAll(${JSON.stringify(selector)})].filter(e=>e.textContent.includes(${JSON.stringify(text)})); if(!els.length) return false; els[0].click(); return true;`);
      if (!ok) throw new Error(`no element with text "${text}"`);
      await sleep(250);
    },
    async mouseClick(x, y) {
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      await sleep(200);
    },
    async clickMap(fx, fy) {
      const r = await api.eval(`const b=document.querySelector('.leaflet-container').getBoundingClientRect(); return {x:b.x,y:b.y,w:b.width,h:b.height};`);
      await api.mouseClick(r.x + r.w * fx, r.y + r.h * fy);
    },
    async setInput(selector, value) {
      await api.eval(`const el=document.querySelector(${JSON.stringify(selector)}); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(el, ${JSON.stringify(String(value))}); el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true}));`);
      await sleep(300);
    },
    async screenshot(file) {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    },
    async viewport(width, height) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await sleep(400);
    },
    async close() {
      ws.close();
      proc.kill();
      await sleep(300);
      try {
        fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch {
        // Edge can still hold its profile folder for a moment: a leftover temp folder is harmless
      }
    },
  };
  return api;
}
