// Writes a flight folder in the format proposed in ../FLIGHT_FILE_FORMAT.md.
//
// This is a JavaScript reference for what drone_perception/map_logger.py should
// write on the Pi (that node is still a stub). The simulator uses it, so the UI's
// post-flight review reads exactly the same files from the simulator and,
// later, from the real drone.

import fs from 'fs';
import path from 'path';
import { toEnu, fromEnu, pointInPolygon } from './geo.js';
import { MISSION_STATE_NAME, SAFETY_REASON_NAME, SAFETY_ACTION_NAME } from './ersds.js';

export const FORMAT = 'ersds.flight_map';
export const FORMAT_VERSION = 1;
export const MAP_FILE = 'map.json';
const COVERAGE_RES_M = 2.0;
const COVERAGE_MARGIN_M = 10;

/** Same folder naming as drone_bringup/launch_helpers.flight_dir(): %Y-%m-%d_%H-%M-%S, local time. */
export function flightFolderName(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

export class MapLogger {
  constructor({ flightsDir, writtenBy = 'map_logger' }) {
    this.flightsDir = flightsDir;
    this.writtenBy = writtenBy;
    this.doc = null;
  }

  get active() {
    return !!this.doc && !this.doc.complete;
  }

  begin({ home, area, searchAltitudeM, waypoints = [], drop = null }) {
    let id = flightFolderName();
    for (let i = 2; fs.existsSync(path.join(this.flightsDir, id)); i++) id = `${flightFolderName()}_${i}`;
    this.id = id;
    this.dir = path.join(this.flightsDir, id);
    fs.mkdirSync(path.join(this.dir, 'snapshots'), { recursive: true });
    this.elapsedS = 0;
    this.lastTrackS = -Infinity;
    this.initCoverage(area);
    this.doc = {
      format: FORMAT,
      version: FORMAT_VERSION,
      flight_dir: id,
      written_by: this.writtenBy,
      started_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      elapsed_s: 0,
      complete: false,
      home: { latitude: home.lat, longitude: home.lon, altitude_m: home.alt ?? null },
      search_area: { latitudes: area.map((p) => p.lat), longitudes: area.map((p) => p.lon) },
      search_altitude_m: searchAltitudeM,
      waypoints: waypoints.map((w) => ({ latitude: w.lat, longitude: w.lon })),
      payload_drop: drop
        ? { mode: drop.mode || 'point', latitude: drop.lat ?? null, longitude: drop.lon ?? null, released: false, released_elapsed_s: null, target_id: null }
        : null,
      mission_state: null,
      state_history: [],
      safety_events: [],
      track: [],
      coverage: this.coverage.public,
      targets: [],
    };
    this.write();
    return id;
  }

  setClock(elapsedS) {
    this.elapsedS = elapsedS;
  }

  initCoverage(area) {
    const ref = area[0];
    const poly = area.map((p) => toEnu(ref, p));
    const xs = poly.map((p) => p.x);
    const ys = poly.map((p) => p.y);
    const x0 = Math.min(...xs) - COVERAGE_MARGIN_M;
    const y0 = Math.min(...ys) - COVERAGE_MARGIN_M;
    const width = Math.ceil((Math.max(...xs) + COVERAGE_MARGIN_M - x0) / COVERAGE_RES_M);
    const height = Math.ceil((Math.max(...ys) + COVERAGE_MARGIN_M - y0) / COVERAGE_RES_M);
    const origin = fromEnu(ref, { x: x0, y: y0 }); // south-west corner of cell (0, 0)
    const local = poly.map((p) => ({ x: p.x - x0, y: p.y - y0 }));
    const data = new Array(width * height);
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const c = { x: (col + 0.5) * COVERAGE_RES_M, y: (row + 0.5) * COVERAGE_RES_M };
        data[row * width + col] = pointInPolygon(c, local) ? 0 : -1;
      }
    }
    this.coverage = {
      origin,
      public: { origin: { latitude: origin.lat, longitude: origin.lon }, resolution_m: COVERAGE_RES_M, width, height, data },
    };
  }

  /** Mark the ground seen by a camera footprint centred under the drone. */
  onPosition({ lat, lon, altRel, heading }, footprint, covering) {
    if (!this.active) return;
    if (this.elapsedS - this.lastTrackS >= 1) {
      this.doc.track.push({ elapsed_s: +this.elapsedS.toFixed(1), latitude: lat, longitude: lon, altitude_m: +altRel.toFixed(1) });
      this.lastTrackS = this.elapsedS;
    }
    if (!covering || !footprint) return;
    const { width, height, resolution_m: res, data } = this.coverage.public;
    const p = toEnu(this.coverage.origin, { lat, lon });
    const h = ((heading || 0) * Math.PI) / 180;
    const reach = Math.hypot(footprint.acrossM, footprint.alongM) / 2;
    const c0 = Math.max(0, Math.floor((p.x - reach) / res));
    const c1 = Math.min(width - 1, Math.floor((p.x + reach) / res));
    const r0 = Math.max(0, Math.floor((p.y - reach) / res));
    const r1 = Math.min(height - 1, Math.floor((p.y + reach) / res));
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const i = row * width + col;
        if (data[i] !== 0) continue;
        const dx = (col + 0.5) * res - p.x;
        const dy = (row + 0.5) * res - p.y;
        const along = dx * Math.sin(h) + dy * Math.cos(h);
        const across = dx * Math.cos(h) - dy * Math.sin(h);
        if (Math.abs(along) <= footprint.alongM / 2 && Math.abs(across) <= footprint.acrossM / 2) data[i] = 100;
      }
    }
  }

  onMissionState(ms) {
    if (!this.doc) return;
    const prev = this.doc.mission_state;
    this.doc.mission_state = {
      state: ms.state,
      state_name: MISSION_STATE_NAME[ms.state],
      current_waypoint: ms.currentWaypoint,
      total_waypoints: ms.totalWaypoints,
      detail: ms.detail,
    };
    if (!prev || prev.state !== ms.state) {
      this.doc.state_history.push({ elapsed_s: +this.elapsedS.toFixed(1), state: ms.state, state_name: MISSION_STATE_NAME[ms.state], detail: ms.detail });
    }
  }

  onSafetyEvent(ev) {
    if (!this.doc) return;
    this.doc.safety_events.push({
      elapsed_s: +this.elapsedS.toFixed(1),
      reason: ev.reason,
      reason_name: SAFETY_REASON_NAME[ev.reason],
      action: ev.action,
      action_name: SAFETY_ACTION_NAME[ev.action],
      detail: ev.detail,
    });
  }

  onPayloadRelease({ lat, lon }, targetId) {
    if (!this.doc?.payload_drop) return;
    Object.assign(this.doc.payload_drop, { latitude: lat, longitude: lon, released: true, released_elapsed_s: +this.elapsedS.toFixed(1), target_id: targetId });
  }

  /** targets: drone_interfaces/Target fields (snake_case, as rosbridge delivers them). */
  setTargets(targets) {
    if (this.doc) this.doc.targets = targets;
  }

  writeSnapshot(name, content) {
    if (!this.doc) return '';
    const rel = `snapshots/${name}`;
    fs.writeFileSync(path.join(this.dir, rel), content);
    return rel;
  }

  /** Atomic write (temp file + rename), so a crash or power loss never leaves a half-written map. */
  write() {
    if (!this.doc) return;
    this.doc.updated_at = new Date().toISOString();
    this.doc.elapsed_s = +this.elapsedS.toFixed(1);
    const file = path.join(this.dir, MAP_FILE);
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(this.doc));
    fs.renameSync(`${file}.tmp`, file);
  }

  finish() {
    if (!this.doc || this.doc.complete) return;
    this.doc.complete = true;
    this.write();
  }
}
