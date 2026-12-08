import os from 'os';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadConfig } from '../config.js';
import { loadErsdsConfig } from '../ersds.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ardus-${prefix}-`));
}

export function testConfig(overrides = {}) {
  return { ...loadConfig({}), flightsDir: tmpDir('flights'), ...overrides };
}

/** The real YAML files from drone_bringup/config. */
export function testErsds(missionFile = 'mission_sim.yaml') {
  return loadErsdsConfig(path.resolve(__dirname, '..', '..', '..', 'drone_bringup', 'config'), missionFile);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function waitFor(fn, timeoutMs = 3000, stepMs = 20) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const v = fn();
    if (v) return v;
    await sleep(stepMs);
  }
  throw new Error('waitFor: timed out');
}
