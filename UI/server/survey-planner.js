// Lawnmower survey planner, written to the same spec as the ROS node
// drone_autonomy/survey_planner.py ("Track spacing is the ground footprint of the
// narrower camera at search altitude, reduced by the overlap setting").
//
// Used by the simulator and for the plan preview in every mode. On the real drone
// the Pi's survey_planner is authoritative: the rosbridge source asks it through
// /autonomy/plan_survey instead.

import { toEnu, fromEnu, pathLengthM, polygonAreaM2, distanceM } from './geo.js';

/** Ground footprint (m) of one camera pointing straight down at altitudeM. */
export function cameraFootprint(cam, altitudeM) {
  const rad = (d) => (d * Math.PI) / 180;
  return {
    acrossM: 2 * altitudeM * Math.tan(rad(cam.hfov_deg) / 2),
    alongM: 2 * altitudeM * Math.tan(rad(cam.vfov_deg) / 2),
  };
}

/** Footprint of the narrower camera (the one that sets track spacing). */
export function narrowestFootprint(cameras, altitudeM) {
  const prints = Object.entries(cameras)
    .filter(([, c]) => c && Number.isFinite(c.hfov_deg) && Number.isFinite(c.vfov_deg))
    .map(([name, c]) => ({ name, ...cameraFootprint(c, altitudeM) }));
  return prints.sort((a, b) => a.acrossM - b.acrossM)[0];
}

/**
 * @param {{area: {lat:number, lon:number}[], altitudeM: number, overlap: number, cameras: object}} req
 * @returns {{ok: boolean, message: string, waypoints: {lat:number, lon:number}[], spacingM?: number, footprint?: object, lengthM?: number, areaM2?: number}}
 */
export function planSurvey({ area, altitudeM, overlap, cameras }) {
  if (!Array.isArray(area) || area.length < 3) return { ok: false, message: 'Search area needs at least 3 corners', waypoints: [] };
  if (!(altitudeM > 0)) return { ok: false, message: 'Altitude must be positive', waypoints: [] };
  const ov = Math.min(0.9, Math.max(0, Number(overlap) || 0));
  const fp = narrowestFootprint(cameras, altitudeM);
  if (!fp) return { ok: false, message: 'No camera geometry (cameras.yaml)', waypoints: [] };
  const spacing = fp.acrossM * (1 - ov);

  const origin = area[0];
  const poly = area.map((p) => toEnu(origin, p));

  // Sweep parallel to the longest edge: fewest turns for typical rectangles.
  let best = { len: -1, angle: 0 };
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > best.len) best = { len, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  }
  const rot = (p, ang) => ({ x: p.x * Math.cos(ang) - p.y * Math.sin(ang), y: p.x * Math.sin(ang) + p.y * Math.cos(ang) });
  const r = poly.map((p) => rot(p, -best.angle));
  const ys = r.map((p) => p.y);
  const yMin = Math.min(...ys);
  const yMax = Math.max(...ys);

  const lines = [];
  for (let y = yMin + spacing / 2; y < yMax; y += spacing) lines.push(y);
  if (!lines.length) lines.push((yMin + yMax) / 2);

  const pts = [];
  lines.forEach((y, k) => {
    const xs = [];
    for (let i = 0; i < r.length; i++) {
      const a = r[i];
      const b = r[(i + 1) % r.length];
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
    }
    xs.sort((m, n) => m - n);
    const row = [];
    for (let i = 0; i + 1 < xs.length; i += 2) row.push({ x: xs[i], y }, { x: xs[i + 1], y });
    if (k % 2 === 1) row.reverse();
    pts.push(...row);
  });

  const waypoints = pts.map((p) => fromEnu(origin, rot(p, best.angle)));
  return {
    ok: waypoints.length > 0,
    message: waypoints.length ? `${lines.length} tracks, ${spacing.toFixed(1)} m apart` : 'Area too small for one track',
    waypoints,
    spacingM: spacing,
    footprint: fp,
    lengthM: pathLengthM(waypoints),
    areaM2: polygonAreaM2(poly),
  };
}

/** Largest distance from home to any corner, for the max_distance_from_home_m check. */
export function maxCornerDistanceM(home, area) {
  return area.reduce((m, p) => Math.max(m, distanceM(home, p)), 0);
}
