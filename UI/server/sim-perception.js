// Simulated perception, standing in for drone_perception (thermal_detector, fpga_bridge,
// target_localizer) while those nodes are stubs. Used by the simulator and by the PX4 SITL
// demo source. Hidden people and one warm decoy are placed in the search area; a "camera"
// footprint under the drone produces noisy hits, merged into Targets with the repo's
// perception.yaml rules (merge_distance_m, confirm_hits). Everything it produces is
// labelled simulated.
import { distanceM, toEnu, pointInPolygon } from './geo.js';
import { narrowestFootprint } from './survey-planner.js';
import { TARGET_SENSOR } from './ersds.js';

export function seededRandom(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
const rosTime = (ms) => ({ sec: Math.floor(ms / 1000), nanosec: (ms % 1000) * 1e6 });

export function sensorText(s) {
  return s === TARGET_SENSOR.BOTH ? 'thermal + visible' : s === TARGET_SENSOR.THERMAL ? 'thermal only' : 'visible only';
}

export class SimPerception {
  /** onConfirm(candidate, targetMsg) is called once per new confirmed target. */
  constructor({ ersds, logger, onConfirm }) {
    this.ersds = ersds;
    this.logger = logger;
    this.onConfirm = onConfirm || (() => {});
    this.objects = [];
    this.candidates = [];
    this.nextTargetId = 1;
    this.rand = Math.random;
  }

  /** Hidden people and one warm decoy inside the area. Seeded from the area, so runs are repeatable. */
  placeObjects(area) {
    const seed = Math.round(Math.abs(area[0].lat * 1e5 + area[0].lon * 1e5));
    const r = seededRandom(seed);
    const origin = area[0];
    const poly = area.map((p) => toEnu(origin, p));
    const xs = poly.map((p) => p.x);
    const ys = poly.map((p) => p.y);
    const objs = [];
    for (const kind of ['person', 'person', 'person', 'warm_object']) {
      for (let tries = 0; tries < 200; tries++) {
        const pt = { x: Math.min(...xs) + r() * (Math.max(...xs) - Math.min(...xs)), y: Math.min(...ys) + r() * (Math.max(...ys) - Math.min(...ys)) };
        if (!pointInPolygon(pt, poly)) continue;
        const lat = origin.lat + (pt.y / 6371000) * (180 / Math.PI);
        const lon = origin.lon + (pt.x / (6371000 * Math.cos((origin.lat * Math.PI) / 180))) * (180 / Math.PI);
        objs.push({ kind, lat, lon });
        break;
      }
    }
    this.objects = objs;
    this.rand = r;
  }

  /** One camera frame at the given drone pose. Returns the number of hits. */
  frame({ lat, lon, altRel, heading, armed }) {
    if (!armed || altRel < 3 || !this.objects.length) return 0;
    const fp = narrowestFootprint(this.ersds.cameras, altRel);
    const per = this.ersds.perception;
    const r = this.rand;
    const h = ((heading || 0) * Math.PI) / 180;
    let hits = 0;
    for (const o of this.objects) {
      const d = toEnu({ lat, lon }, o);
      const along = d.x * Math.sin(h) + d.y * Math.cos(h);
      const across = d.x * Math.cos(h) - d.y * Math.sin(h);
      if (Math.abs(along) > fp.alongM / 2 || Math.abs(across) > fp.acrossM / 2) continue;
      let sensors = 0;
      if (r() < (o.kind === 'person' ? 0.55 : 0.45)) sensors |= TARGET_SENSOR.THERMAL;
      if (o.kind === 'person' && r() < 0.35) sensors |= TARGET_SENSOR.VISIBLE;
      if (!sensors) continue;
      hits++;
      const sigma = 0.6 + 0.04 * altRel;
      const meas = { lat: o.lat + (gauss(r) * sigma) / 111320, lon: o.lon + (gauss(r) * sigma) / (111320 * Math.cos((o.lat * Math.PI) / 180)), sigma, sensors, kind: o.kind };
      this.mergeHit(meas, per);
    }
    return hits;
  }

  mergeHit(meas, per) {
    const now = Date.now();
    let c = this.candidates.find((k) => distanceM(k, meas) < per.merge_distance_m);
    if (!c) {
      c = { lat: meas.lat, lon: meas.lon, hits: 0, sensors: 0, sigma: meas.sigma, firstSeen: now, kind: meas.kind, id: null, snapshot: '' };
      this.candidates.push(c);
    }
    c.lat = (c.lat * c.hits + meas.lat) / (c.hits + 1);
    c.lon = (c.lon * c.hits + meas.lon) / (c.hits + 1);
    c.hits += 1;
    c.sensors |= meas.sensors;
    c.lastSeen = now;
    if (c.id == null && c.hits >= per.confirm_hits) {
      c.id = this.nextTargetId++;
      c.snapshot = this.logger?.writeSnapshot(`target_${c.id}.svg`, thermalSnapshotSvg(c.id)) || '';
      this.onConfirm(c, this.targetMsg(c));
    }
  }

  /** drone_interfaces/Target, field for field (snake_case, as rosbridge delivers it). */
  targetMsg(c) {
    const conf = Math.min(0.98, 1 - 0.72 ** c.hits) * (c.sensors === TARGET_SENSOR.BOTH ? 1 : 0.85);
    return {
      id: c.id,
      latitude: c.lat,
      longitude: c.lon,
      position_uncertainty_m: +(c.sigma / Math.sqrt(c.hits) + 0.5).toFixed(2),
      confidence: +(c.kind === 'person' ? conf : Math.min(conf, 0.55)).toFixed(2),
      sensors: c.sensors,
      hit_count: c.hits,
      first_seen: rosTime(c.firstSeen),
      last_seen: rosTime(c.lastSeen),
      snapshot_file: c.snapshot,
    };
  }

  confirmed() {
    return this.candidates.filter((c) => c.id != null).sort((a, b) => a.id - b.id).map((c) => this.targetMsg(c));
  }
}

/** Placeholder "thermal crop" so the review screen has something to show. Clearly labelled as simulated. */
export function thermalSnapshotSvg(id) {
  const angle = (id * 47) % 180;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="192" viewBox="0 0 256 192">
<defs><radialGradient id="g"><stop offset="0" stop-color="#fff7c2"/><stop offset=".35" stop-color="#ff8a00"/><stop offset=".75" stop-color="#b3003c"/><stop offset="1" stop-color="#2a0045" stop-opacity="0"/></radialGradient></defs>
<rect width="256" height="192" fill="#2a0045"/>
<ellipse cx="128" cy="96" rx="34" ry="15" fill="url(#g)" transform="rotate(${angle} 128 96)"/>
<text x="8" y="184" font-family="monospace" font-size="11" fill="#fff">SIMULATED thermal crop T${id}</text>
</svg>`;
}
