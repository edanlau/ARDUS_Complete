// Simulator sites, chosen with SIM_SITE. Mission Control only: the team's
// drone_bringup/config/mission_sim.yaml is never modified.
//
//   sitl     PX4 SITL default home (Zurich). Matches mission_sim.yaml and Gazebo,
//            so the simulator lines up with a real SITL run. Default.
//   uottawa  Demo site on the University of Ottawa campus, for presentations.
//
// A site with an `area` replaces the search area from the mission YAML in memory.

import { fromEnu } from './geo.js';

/** Rectangle from metre offsets (north/east) around home, corners in order. */
function rect(home, north0, north1, east0, east1) {
  return [
    fromEnu(home, { x: east0, y: north0 }),
    fromEnu(home, { x: east1, y: north0 }),
    fromEnu(home, { x: east1, y: north1 }),
    fromEnu(home, { x: east0, y: north1 }),
  ].map((p) => ({ lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6) }));
}

/** Rectangle of length x width metres centred at (east, north) from home, long side rotated angleDeg from east (counter-clockwise). */
function rotatedRect(home, east, north, length, width, angleDeg) {
  const a = (angleDeg * Math.PI) / 180;
  const u = { x: Math.cos(a), y: Math.sin(a) }; // along the long side
  const v = { x: -Math.sin(a), y: Math.cos(a) }; // across
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    .map(([i, j]) => fromEnu(home, { x: east + (i * length * u.x + j * width * v.x) / 2, y: north + (i * length * u.y + j * width * v.y) / 2 }))
    .map((p) => ({ lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6) }));
}

// Takeoff at the west edge of the sports field east of King Edward Ave; search area over the field.
const UOTTAWA_HOME = { lat: 45.420527, lon: -75.677658, alt: 70 };

export const SIM_SITES = {
  sitl: {
    label: 'mission_sim.yaml (PX4 SITL home, Zurich)',
    home: { lat: 47.397742, lon: 8.545594, alt: 488.0 },
    area: null,
  },
  uottawa: {
    label: 'uOttawa demo site',
    home: UOTTAWA_HOME,
    area: rotatedRect(UOTTAWA_HOME, 57, 8, 95, 50, 30), // aligned with the field
  },
};

export function getSimSite(name) {
  const site = SIM_SITES[name];
  if (!site) throw new Error(`SIM_SITE must be one of ${Object.keys(SIM_SITES).join(', ')} (got "${name}")`);
  return site;
}
