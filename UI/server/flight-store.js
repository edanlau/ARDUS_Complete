// Reads flight folders from ERSDS_FLIGHTS_DIR (default ~/ersds_flights), in the
// format described in ../FLIGHT_FILE_FORMAT.md. Used by the post-flight review
// (FR5, FR6, FR7) and works with no link to the drone at all.

import fs from 'fs';
import path from 'path';
import { FORMAT, MAP_FILE } from './map-logger.js';
import { pathLengthM } from './geo.js';

const SAFE_ID = /^[\w.-]+$/;

export function isSafeId(id) {
  return typeof id === 'string' && SAFE_ID.test(id) && id !== '.' && id !== '..';
}

export function readFlight(flightsDir, id) {
  if (!isSafeId(id)) return null;
  const file = path.join(flightsDir, id, MAP_FILE);
  if (!fs.existsSync(file)) return null;
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (doc.format !== FORMAT) throw new Error(`${id}/${MAP_FILE} is not an ${FORMAT} file`);
  return doc;
}

export function coverageStats(doc) {
  const data = doc.coverage?.data || [];
  let inside = 0;
  let covered = 0;
  for (const v of data) {
    if (v >= 0) inside++;
    if (v >= 50) covered++;
  }
  return { insideCells: inside, coveredCells: covered, pct: inside ? (100 * covered) / inside : null };
}

export function summarize(doc) {
  const track = (doc.track || []).map((p) => ({ lat: p.latitude, lon: p.longitude }));
  return {
    id: doc.flight_dir,
    startedAt: doc.started_at,
    elapsedS: doc.elapsed_s,
    complete: !!doc.complete,
    writtenBy: doc.written_by,
    targets: (doc.targets || []).length,
    safetyEvents: (doc.safety_events || []).length,
    coveragePct: coverageStats(doc).pct,
    distanceM: pathLengthM(track),
    finalState: doc.mission_state?.state_name || null,
  };
}

export function listFlights(flightsDir) {
  if (!fs.existsSync(flightsDir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(flightsDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !isSafeId(entry.name)) continue;
    try {
      const doc = readFlight(flightsDir, entry.name);
      if (doc) out.push(summarize(doc));
    } catch (e) {
      out.push({ id: entry.name, error: e.message });
    }
  }
  return out.sort((a, b) => String(b.id).localeCompare(String(a.id)));
}

/** Resolve a file inside a flight folder (snapshots), refusing anything outside it. */
export function flightFilePath(flightsDir, id, rel) {
  if (!isSafeId(id)) return null;
  const base = path.resolve(flightsDir, id);
  const full = path.resolve(base, rel);
  if (!full.startsWith(base + path.sep) || !fs.existsSync(full)) return null;
  return full;
}

const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const timeStr = (t) => (t && Number.isFinite(t.sec) ? new Date(t.sec * 1000 + (t.nanosec || 0) / 1e6).toISOString() : '');

export const SENSOR_LABEL = { 1: 'visible', 2: 'thermal', 3: 'visible+thermal' };

export function targetsCsv(doc) {
  const head = ['id', 'latitude', 'longitude', 'position_uncertainty_m', 'confidence', 'sensors', 'hit_count', 'first_seen', 'last_seen', 'snapshot_file'];
  const rows = (doc.targets || []).map((t) => [
    t.id, t.latitude.toFixed(7), t.longitude.toFixed(7), t.position_uncertainty_m?.toFixed(1), t.confidence?.toFixed(2),
    SENSOR_LABEL[t.sensors] || t.sensors, t.hit_count, timeStr(t.first_seen), timeStr(t.last_seen), t.snapshot_file,
  ]);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}
