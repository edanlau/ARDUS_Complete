// Mission upload (midterm report, Figures 6 and 7): the operator uploads the plan,
// the drone side validates it and answers "waypoints ready" (state Uploaded); Start
// then launches exactly what was uploaded.
//
// validateMissionRequest() holds the checks mission_manager must do before leaving
// IDLE. It is the reference for the proposed /autonomy/start_mission service.

import { maxCornerDistanceM } from './survey-planner.js';

export const DROP_MODES = ['none', 'point', 'first_target'];

/** Accepts the old {lat, lon} drop shape too. */
export function normalizeDrop(drop) {
  if (!drop) return { mode: 'none' };
  if (drop.mode === 'first_target') return { mode: 'first_target' };
  if (Number.isFinite(drop.lat) && Number.isFinite(drop.lon)) return { mode: 'point', lat: drop.lat, lon: drop.lon };
  return { mode: 'none' };
}

/**
 * @param req   { area: [{lat, lon}], altitudeM, overlap, drop }
 * @param ctx   { home: {lat, lon} | null, missionStateName: string | null, armed: boolean | null, safety: safety.yaml }
 * @returns     { ok: boolean, message: string }
 */
export function validateMissionRequest(req, ctx) {
  const area = req?.area;
  if (!Array.isArray(area) || area.length < 3) return { ok: false, message: 'Search area needs at least 3 corners' };
  if (!area.every((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)) {
    return { ok: false, message: 'Search area has an invalid coordinate' };
  }
  if (!(req.altitudeM >= 5 && req.altitudeM <= 120)) return { ok: false, message: 'Search altitude must be between 5 and 120 m' };
  if (!(req.overlap >= 0 && req.overlap <= 0.9)) return { ok: false, message: 'Track overlap must be between 0 and 0.9' };
  if (ctx.missionStateName && !['IDLE', 'COMPLETE'].includes(ctx.missionStateName)) {
    return { ok: false, message: `mission_manager is busy (${ctx.missionStateName})` };
  }
  if (ctx.armed) return { ok: false, message: 'The drone is armed' };
  if (!ctx.home) return { ok: false, message: 'Home position unknown: cannot check the distance limit' };
  const far = maxCornerDistanceM(ctx.home, area);
  const max = ctx.safety.max_distance_from_home_m;
  if (far > max) return { ok: false, message: `A corner is ${Math.round(far)} m from home (max_distance_from_home_m = ${max})` };
  const drop = normalizeDrop(req.drop);
  if (drop.mode === 'point' && maxCornerDistanceM(ctx.home, [drop]) > max) return { ok: false, message: 'Drop point is beyond max_distance_from_home_m' };
  return { ok: true, message: `Valid: farthest corner ${Math.round(far)} m from home` };
}
