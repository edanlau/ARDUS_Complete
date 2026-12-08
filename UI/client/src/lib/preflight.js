// FR3: pre-flight checklist with live values. "Start mission" stays locked until
// every required item passes (midterm report, Figure 8).
//
// status: 'pass' | 'fail' | 'unknown' (cannot be checked from this source) | 'warn' (advisory only)

import { fmtAge } from './format.js';

export function preflightChecks({ snap, info, ageOf, upload, fieldConfirmed }) {
  const v = snap.vehicle;
  const staleMs = info.staleMs;
  const fresh = (g) => g && ageOf(g) <= staleMs;
  const hbMs = (info.ersds.safety.heartbeat_timeout_s || 2) * 1000;
  const minBat = info.preflight.minBatteryPct;
  const minSats = info.preflight.minSatellites;
  const maxDist = info.ersds.safety.max_distance_from_home_m;
  const checks = [];
  const add = (id, label, status, value, opts = {}) => checks.push({ id, label, status, value, required: opts.required ?? true, hint: opts.hint });

  add('link', 'Link to the drone', snap.source.connected ? 'pass' : 'fail', snap.source.connected ? snap.source.label : 'lost or not connected');

  if (!v.status) add('px4', 'PX4 status', 'fail', 'no data');
  else if (!fresh(v.status)) add('px4', 'PX4 status', 'fail', `stale (${fmtAge(ageOf(v.status))})`);
  else if (v.status.failsafe) add('px4', 'PX4 status', 'fail', 'failsafe active');
  else if (v.status.preflightOk === false) add('px4', 'PX4 status', 'fail', 'pre-flight checks failing (see QGroundControl)');
  else add('px4', 'PX4 status', 'pass', `${v.status.navStateName}${v.status.preflightOk == null ? ' (pre-arm state unknown)' : ', checks pass'}`);

  add('ground', 'Drone on the ground, disarmed', v.status && !v.status.armed ? 'pass' : 'fail', v.status ? (v.status.armed ? 'ARMED' : 'disarmed') : '—');

  const gpsOk = fresh(v.gps) && v.gps.fixType >= 3 && v.gps.satellites >= minSats;
  add('gps', `Position estimate (GPS 3D fix, ≥ ${minSats} satellites)`, gpsOk ? 'pass' : 'fail', v.gps ? `fix ${v.gps.fixType}, ${v.gps.satellites ?? '—'} sats` : 'no data');

  const rc = v.status?.rcOk;
  if (rc == null) add('rc', 'RC link (safety pilot)', 'unknown', 'not reported by this source: check on the transmitter', { required: false });
  else add('rc', 'RC link (safety pilot)', rc ? 'pass' : 'fail', rc ? 'receiver OK' : 'RC signal lost');

  const bat = v.battery?.remaining;
  add('battery', `Flight battery ≥ ${minBat} %`, fresh(v.battery) && bat * 100 >= minBat ? 'pass' : 'fail', bat == null ? 'no data' : `${Math.round(bat * 100)} %, ${v.battery.voltage ?? '—'} V`);

  const comp = snap.compute;
  if (!comp) add('compute', 'Compute battery (Pi UPS)', 'warn', 'no data (topic not defined yet)', { required: false });
  else add('compute', 'Compute battery (Pi UPS) ≥ 50 %', comp.remaining >= 0.5 ? 'pass' : 'fail', `${Math.round(comp.remaining * 100)} %`);

  const percep = (g, label) => {
    if (snap.source.kind === 'mavlink') return add(label, label === 'thermal' ? 'Thermal camera publishing' : 'FPGA / RGB detections publishing', 'unknown', 'not visible over MAVLink');
    const age = ageOf(g);
    add(label, label === 'thermal' ? 'Thermal camera publishing' : 'FPGA / RGB detections publishing', age != null && age <= hbMs ? 'pass' : 'fail', age == null ? 'silent' : `last ${fmtAge(age)}`, {
      hint: 'safety_monitor returns home if this goes silent',
    });
  };
  percep(snap.perception.thermal, 'thermal');
  percep(snap.perception.rgb, 'rgb');

  const ms = snap.mission;
  if (snap.source.kind === 'mavlink') add('mission', 'mission_manager ready', 'unknown', 'not visible over MAVLink');
  else add('mission', 'mission_manager ready (IDLE or COMPLETE)', ms && fresh(ms) && ['IDLE', 'COMPLETE'].includes(ms.stateName) ? 'pass' : 'fail', ms ? ms.stateName : 'no data');

  // The upload was validated on the drone side (area, altitude, ≤ max_distance_from_home_m, mission state).
  const u = upload.uploaded;
  if (upload.matches) add('uploaded', 'Mission uploaded, waypoints ready', 'pass', `${u.waypoints.length} waypoints, ≤ ${Math.round(u.maxCornerDistanceM)} m from home (limit ${maxDist} m)`);
  else if (u) add('uploaded', 'Mission uploaded, waypoints ready', 'fail', 'plan changed since the upload: upload again in Plan');
  else add('uploaded', 'Mission uploaded, waypoints ready', 'fail', 'not uploaded: Plan → Upload mission');

  add('field', 'Field checks done (see below)', fieldConfirmed ? 'pass' : 'fail', fieldConfirmed ? 'confirmed by operator' : 'not confirmed');

  const blocking = checks.filter((c) => c.required && c.status !== 'pass');
  return { checks, ready: blocking.length === 0, blocking };
}

/** From Documents/Flight Procedure_Information/Drone Preflight Checklist.xlsx (FIELD CHECK + POWER UP). */
export const FIELD_CHECKS = [
  'Area clear of people, trees and power lines',
  'Weather and wind OK; flying within Transport Canada rules',
  'Home position set at the takeoff spot',
  'Safety pilot has the RC transmitter in hand, ready to switch to manual or Return',
  'Failsafes set on PX4: low battery, geofence, return altitude, offboard loss, RC loss',
];
