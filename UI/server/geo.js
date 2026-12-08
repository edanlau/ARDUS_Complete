// Small geodesy helpers. Local ENU uses an equirectangular approximation,
// accurate to well under 1 % over the few hundred metres of a search area.

export const EARTH_R = 6371000;
const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

export function distanceM(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDeg(a, b) {
  const y = Math.sin(toRad(b.lon - a.lon)) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lon - a.lon));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** lat/lon -> local ENU metres (x east, y north) around origin. */
export function toEnu(origin, p) {
  return {
    x: toRad(p.lon - origin.lon) * EARTH_R * Math.cos(toRad(origin.lat)),
    y: toRad(p.lat - origin.lat) * EARTH_R,
  };
}

/** Local ENU metres -> lat/lon around origin. */
export function fromEnu(origin, { x, y }) {
  return {
    lat: origin.lat + toDeg(y / EARTH_R),
    lon: origin.lon + toDeg(x / (EARTH_R * Math.cos(toRad(origin.lat)))),
  };
}

export function moveToward(pos, target, meters) {
  const d = distanceM(pos, target);
  if (d <= meters || d === 0) return { lat: target.lat, lon: target.lon };
  const f = meters / d;
  return { lat: pos.lat + (target.lat - pos.lat) * f, lon: pos.lon + (target.lon - pos.lon) * f };
}

/** Ray-casting point-in-polygon on ENU points. */
export function pointInPolygon(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Polygon area in m² (shoelace on ENU points). */
export function polygonAreaM2(polyEnu) {
  let s = 0;
  for (let i = 0, j = polyEnu.length - 1; i < polyEnu.length; j = i++) s += polyEnu[j].x * polyEnu[i].y - polyEnu[i].x * polyEnu[j].y;
  return Math.abs(s) / 2;
}

export function pathLengthM(points) {
  let d = 0;
  for (let i = 1; i < points.length; i++) d += distanceM(points[i - 1], points[i]);
  return d;
}
