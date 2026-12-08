// Plan helpers shared by the Plan tab, the pre-flight checklist and the header.

/** Ground width seen by the narrower camera (sets track spacing, as survey_planner does). */
export function narrowestAcrossM(cameras, altitudeM) {
  const widths = Object.values(cameras || {})
    .filter((c) => c && Number.isFinite(c.hfov_deg))
    .map((c) => 2 * altitudeM * Math.tan((c.hfov_deg * Math.PI) / 360));
  return widths.length ? Math.min(...widths) : 0;
}

export const spacingFromOverlap = (acrossM, overlap) => acrossM * (1 - overlap);

export function overlapFromSpacing(acrossM, spacingM) {
  if (!(acrossM > 0) || !(spacingM > 0)) return 0;
  return Math.round(Math.min(0.9, Math.max(0, 1 - spacingM / acrossM)) * 100) / 100;
}

/** Same shape as the server's normalizeDrop(). */
export function normalizeDrop(drop) {
  if (!drop) return { mode: 'none' };
  if (drop.mode === 'first_target') return { mode: 'first_target' };
  if (Number.isFinite(drop.lat) && Number.isFinite(drop.lon)) return { mode: 'point', lat: drop.lat, lon: drop.lon };
  return { mode: 'none' };
}

/** True when the uploaded plan is exactly the plan on screen. */
export function sameAsUploaded(plan, uploaded) {
  if (!plan || !uploaded) return false;
  const key = (p) => JSON.stringify({ area: p.area.map((c) => [c.lat, c.lon]), alt: Number(p.altitudeM), ov: Number(p.overlap), drop: normalizeDrop(p.drop) });
  return key(plan) === key(uploaded);
}

/**
 * Ground states around the flight (midterm Fig. 7): Idle → Planning → Uploaded → Ready → [flight] → Review.
 * Flight states come from mission_manager; on the ground the UI adds its own.
 */
export function groundPhase({ missionState, plan, upload, preflightReady, tab }) {
  if (missionState && !['IDLE', 'COMPLETE'].includes(missionState)) return null; // in flight: show MissionState only
  if (upload.matches && preflightReady) return 'READY';
  if (upload.matches) return 'UPLOADED';
  if (missionState === 'COMPLETE') return 'REVIEW'; // after landing, until the next upload (Fig. 7: Review → new mission)
  if (tab === 'review') return 'REVIEW';
  if (plan.area.length) return 'PLANNING';
  return 'IDLE';
}
