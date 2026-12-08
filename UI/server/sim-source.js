// Simulated drone, standing in for the whole ERSDS stack so the UI can be built,
// tested and demoed with no hardware. It mimics, with the repo's names and formats:
//   PX4 (nav_state, arming, Offboard, AUTO_RTL, AUTO_LAND, battery, GPS)
//   drone_autonomy/mission_manager   MissionState: IDLE -> PLAN -> TAKEOFF -> TRANSIT -> SEARCH -> (INVESTIGATE) -> RETURN -> COMPLETE
//   drone_autonomy/safety_monitor    SafetyEvent from safety.yaml limits
//   drone_perception/target_localizer Target / TargetArray (merge_distance_m, confirm_hits)
//   drone_perception/map_logger      flight folder in ERSDS_FLIGHTS_DIR (see FLIGHT_FILE_FORMAT.md)
// Tunables come from drone_bringup/config/*.yaml (mission_sim.yaml by default).
//
// "Link" here means what the ground station receives. sim_link_loss cuts it for a
// few seconds: the simulated drone keeps flying its mission, the UI just stops
// hearing about it (T4).

import { SourceBase } from './source-base.js';
import {
  MISSION_STATE as MS, MISSION_STATE_NAME, SAFETY_REASON, SAFETY_ACTION, PX4_NAV, PX4_NAV_STATE,
} from './ersds.js';
import { distanceM, bearingDeg, moveToward } from './geo.js';
import { planSurvey, narrowestFootprint, maxCornerDistanceM } from './survey-planner.js';
import { MapLogger } from './map-logger.js';
import { normalizeDrop } from './mission-upload.js';
import { SimPerception, sensorText } from './sim-perception.js';

// PX4 SITL default home, so the simulator lines up with mission_sim.yaml and Gazebo.
export const SITL_HOME = { lat: 47.397742, lon: 8.545594, alt: 488.0 };

const FLYING_STATES = [MS.TAKEOFF, MS.TRANSIT, MS.SEARCH, MS.INVESTIGATE];
const SEARCHING_STATES = [MS.TRANSIT, MS.SEARCH, MS.INVESTIGATE];

// ---------------------------------------------------------------------------
// PX4 stand-in
// ---------------------------------------------------------------------------
class SimPx4 {
  constructor(home) {
    this.home = home;
    this.rtlAltM = 30; // RTL_RETURN_ALT on our Pixhawk (2026-11-17 log)
    this.reset();
  }

  reset() {
    Object.assign(this, {
      armed: false, nav: PX4_NAV.POSCTL, landed: true, failsafe: false,
      lat: this.home.lat, lon: this.home.lon, altRel: 0, heading: 0, groundSpeed: 0,
      remaining: 1.0, setpoint: null, takeoffAltM: 5,
    });
  }

  get navName() {
    return PX4_NAV_STATE[this.nav] || `NAV_${this.nav}`;
  }

  arm() {
    if (this.armed) return 'Already armed';
    if (this.remaining < 0.2) return 'Arming denied: battery too low';
    this.armed = true;
    this.landed = true;
    return null;
  }

  disarm() {
    if (!this.landed) return 'Cannot disarm in flight';
    this.armed = false;
    return null;
  }

  /** FlightCommand START_OFFBOARD: start setpoint stream, switch to Offboard, arm. */
  startOffboard(setpoint) {
    this.setpoint = setpoint;
    const err = this.armed ? null : this.arm();
    if (err) return err;
    this.nav = PX4_NAV.OFFBOARD;
    return null;
  }

  moveTo(target, altM, speed, dt) {
    const pos = { lat: this.lat, lon: this.lon };
    const d = distanceM(pos, target);
    if (d > 0.2) this.heading = bearingDeg(pos, target);
    const next = moveToward(pos, target, speed * dt);
    this.groundSpeed = d > 0.2 ? Math.min(speed, d / Math.max(dt, 1e-3)) : 0;
    this.lat = next.lat;
    this.lon = next.lon;
    const dz = altM - this.altRel;
    this.altRel += Math.sign(dz) * Math.min(Math.abs(dz), (dz > 0 ? 2.5 : 1.5) * dt);
  }

  descend(dt) {
    this.groundSpeed = 0;
    this.altRel = Math.max(0, this.altRel - 1.0 * dt);
    if (this.altRel === 0) {
      this.landed = true;
      this.armed = false; // PX4 auto-disarms after landing
    }
  }

  tick(dt) {
    if (!this.armed) {
      this.groundSpeed = 0;
      return;
    }
    if (this.altRel > 0.3) this.landed = false;
    const home = { lat: this.home.lat, lon: this.home.lon };
    switch (this.nav) {
      case PX4_NAV.OFFBOARD:
        if (this.setpoint) this.moveTo(this.setpoint, this.setpoint.alt, this.setpoint.speed, dt);
        break;
      case PX4_NAV.AUTO_TAKEOFF:
        this.moveTo({ lat: this.lat, lon: this.lon }, this.takeoffAltM, 0, dt);
        if (this.altRel >= this.takeoffAltM - 0.1) this.nav = PX4_NAV.AUTO_LOITER;
        break;
      case PX4_NAV.AUTO_RTL: {
        const d = distanceM({ lat: this.lat, lon: this.lon }, home);
        if (d > 1.5 && this.altRel < this.rtlAltM - 0.5) this.moveTo({ lat: this.lat, lon: this.lon }, this.rtlAltM, 0, dt);
        else if (d > 1.5) this.moveTo(home, this.altRel, 5, dt);
        else this.descend(dt);
        break;
      }
      case PX4_NAV.AUTO_LAND:
        this.descend(dt);
        break;
      default:
        this.groundSpeed = 0; // POSCTL / AUTO_LOITER: hold
    }
    const flying = this.altRel > 0.3;
    this.remaining = Math.max(0, this.remaining - dt * (flying ? 0.0011 : 0.00015));
  }

  get voltage() {
    return +(4 * (3.3 + 0.85 * this.remaining)).toFixed(2); // 4S pack
  }
}

// ---------------------------------------------------------------------------
// The simulated stack
// ---------------------------------------------------------------------------
export class SimSource extends SourceBase {
  constructor(opts) {
    super({ kind: 'sim', label: 'Simulator', ...opts });
    this.detail = `Parameters from ${this.ersds.found.length ? this.ersds.found.join(', ') : 'built-in defaults'}`;
    this.home = this.ersds.simHome || SITL_HOME; // SIM_SITE, see sim-sites.js
    this.px4 = new SimPx4(this.home);
    this.logger = new MapLogger({ flightsDir: this.config.flightsDir, writtenBy: 'mission_control simulator' });
    this.linkDownUntil = 0;
    this.resetMission();
    this.mm.detail = 'Waiting for a mission';
  }

  get capabilities() {
    return { startMission: true, emergency: true, direct: true, simControls: true, planService: false };
  }

  get linkUp() {
    return Date.now() >= this.linkDownUntil;
  }

  resetMission() {
    this.mm = { state: MS.IDLE, currentWaypoint: 0, totalWaypoints: 0, detail: '', waypoints: [], timer: 0, paused: false, investigate: [], investigating: null, holdS: 0 };
    this.simClock = 0;
    this.perception = new SimPerception({
      ersds: this.ersds,
      logger: this.logger,
      onConfirm: (c, t) => {
        this.droneLog('alert', `Target T${c.id} confirmed: ${sensorText(t.sensors)}, ${Math.round(t.confidence * 100)} % confidence`);
        if (this.ersds.mission.investigate_targets && [MS.SEARCH, MS.TRANSIT].includes(this.mm.state)) this.mm.investigate.push(c);
      },
    });
    this.raised = new Set();
    this.perceptionAccum = 0;
  }

  start() {
    this.last = Date.now();
    this.slowAccum = 1;
    this.writeAccum = 0;
    this.timer = setInterval(() => {
      const now = Date.now();
      const realDt = (now - this.last) / 1000;
      this.last = now;
      this.tick(realDt * this.config.simSpeed, realDt);
    }, 100);
  }

  stop() {
    super.stop();
    clearInterval(this.timer);
    this.logger.finish();
  }

  /** Messages from the drone only reach the ground station while the link is up. */
  droneLog(level, message) {
    if (this.linkUp) this.log(level, message);
  }

  // ---------------------------------------------------------------- commands
  async command(cmd, payload = {}) {
    const px4 = this.px4;
    switch (cmd) {
      case 'start_mission':
        return this.startMission(payload);
      case 'rtl':
        if (!px4.armed || px4.landed) return { ok: false, message: 'RTL: the drone is not flying' };
        px4.nav = PX4_NAV.AUTO_RTL;
        return { ok: true, message: 'RTL accepted by PX4' };
      case 'land':
        if (!px4.armed || px4.landed) return { ok: false, message: 'Land: the drone is not flying' };
        px4.nav = PX4_NAV.AUTO_LAND;
        return { ok: true, message: 'Land accepted by PX4' };
      case 'arm': {
        const err = px4.arm();
        return err ? { ok: false, message: err } : { ok: true, message: 'Armed' };
      }
      case 'disarm': {
        const err = px4.disarm();
        return err ? { ok: false, message: err } : { ok: true, message: 'Disarmed' };
      }
      case 'takeoff':
        if (!px4.armed) return { ok: false, message: 'Arm first' };
        if (!px4.landed) return { ok: false, message: 'Already flying' };
        px4.takeoffAltM = this.ersds.mission.takeoff_altitude_m;
        px4.nav = PX4_NAV.AUTO_TAKEOFF;
        return { ok: true, message: `Takeoff to ${px4.takeoffAltM} m` };
      case 'pause':
        if (!SEARCHING_STATES.includes(this.mm.state)) return { ok: false, message: 'Nothing to pause' };
        this.mm.paused = true;
        return { ok: true, message: 'Mission paused (holding in Offboard)' };
      case 'resume':
        if (!this.mm.paused) return { ok: false, message: 'Mission is not paused' };
        this.mm.paused = false;
        return { ok: true, message: 'Mission resumed' };
      case 'sim_link_loss': {
        const s = Math.min(120, Math.max(1, Number(payload.seconds) || 10));
        this.linkDownUntil = Date.now() + s * 1000;
        this.log('warn', `[SIM] Telemetry link cut for ${s} s. The drone keeps flying its mission.`);
        return { ok: true, message: `Link cut for ${s} s` };
      }
      default:
        return { ok: false, message: `Unknown command ${cmd}` };
    }
  }

  startMission({ area, altitudeM, overlap, drop } = {}) {
    const m = this.ersds.mission;
    const safety = this.ersds.safety;
    if (![MS.IDLE, MS.COMPLETE].includes(this.mm.state)) return { ok: false, message: `Mission already running (${MISSION_STATE_NAME[this.mm.state]})` };
    if (this.px4.armed) return { ok: false, message: 'Drone already armed' };
    if (!Array.isArray(area) || area.length < 3) return { ok: false, message: 'Draw a search area (3 corners or more)' };
    const far = maxCornerDistanceM(this.home, area);
    if (far > safety.max_distance_from_home_m) {
      return { ok: false, message: `Refused: a corner is ${Math.round(far)} m from home (max_distance_from_home_m = ${safety.max_distance_from_home_m})` };
    }
    this.resetMission();
    this.safetyEvents = [];
    this.setTargets([]);
    const alt = Number(altitudeM) || m.search_altitude_m;
    const ov = Number.isFinite(Number(overlap)) ? Number(overlap) : m.track_overlap;
    const d = normalizeDrop(drop);
    this.plan = { area, altitudeM: alt, overlap: ov, drop: d, waypoints: [] };
    // Payload release: no hardware and no DROP state in MissionState.msg yet, so this is simulated only.
    this.payload = { mode: d.mode, released: false, lat: d.lat ?? null, lon: d.lon ?? null, targetId: null };
    this.setMission(MS.PLAN, 'Asking survey_planner for a lawnmower pattern');
    this.mm.timer = 1.0;
    return { ok: true, message: 'Mission accepted by mission_manager' };
  }

  finishPlanning() {
    const p = this.plan;
    const res = planSurvey({ area: p.area, altitudeM: p.altitudeM, overlap: p.overlap, cameras: this.ersds.cameras });
    if (!res.ok) {
      this.setMission(MS.IDLE, `Planning failed: ${res.message}`);
      return;
    }
    p.waypoints = res.waypoints;
    p.spacingM = res.spacingM;
    this.mm.waypoints = res.waypoints;
    this.mm.totalWaypoints = res.waypoints.length;
    this.mm.currentWaypoint = 0;
    this.perception.placeObjects(p.area);
    const id = this.logger.begin({ home: this.home, area: p.area, searchAltitudeM: p.altitudeM, waypoints: res.waypoints, drop: p.drop.mode === 'none' ? null : p.drop });
    this.droneLog('info', `Planned ${res.message}; logging to ${id}`);
    const err = this.px4.startOffboard(this.setpointAt(this.home, this.ersds.mission.takeoff_altitude_m));
    if (err) {
      this.setMission(MS.IDLE, `START_OFFBOARD failed: ${err}`);
      this.logger.finish();
      return;
    }
    this.setMission(MS.TAKEOFF, `Climbing to ${this.ersds.mission.takeoff_altitude_m} m`);
  }

  setpointAt(p, alt) {
    return { lat: p.lat, lon: p.lon, alt, speed: this.ersds.mission.cruise_speed_m_s };
  }

  setMission(state, detail) {
    if (state !== this.mm.state) this.droneLog(state === MS.RETURN ? 'warn' : 'info', `Mission: ${MISSION_STATE_NAME[state]}${detail ? ` (${detail})` : ''}`);
    this.mm.state = state;
    this.mm.detail = detail;
  }

  // ---------------------------------------------------------------- mission_manager
  arrived(target, alt) {
    return distanceM({ lat: this.px4.lat, lon: this.px4.lon }, target) < 1.5 && Math.abs(this.px4.altRel - alt) < 1;
  }

  missionTick(dt) {
    const mm = this.mm;
    const px4 = this.px4;
    const m = this.ersds.mission;
    const searchAlt = this.plan?.altitudeM ?? m.search_altitude_m;

    if (mm.state === MS.PLAN) {
      mm.timer -= dt;
      if (mm.timer <= 0) this.finishPlanning();
      return;
    }
    if (FLYING_STATES.includes(mm.state) && px4.nav !== PX4_NAV.OFFBOARD) {
      this.setMission(MS.RETURN, `PX4 left Offboard (${px4.navName}): pilot or operator took over`);
      return;
    }
    if (mm.paused && SEARCHING_STATES.includes(mm.state)) {
      px4.setpoint = this.setpointAt({ lat: px4.lat, lon: px4.lon }, px4.altRel);
      mm.detail = 'Paused by operator';
      return;
    }

    switch (mm.state) {
      case MS.TAKEOFF:
        if (px4.altRel >= m.takeoff_altitude_m - 0.3) this.setMission(MS.TRANSIT, 'Flying to the first waypoint');
        break;
      case MS.TRANSIT: {
        const wp = mm.waypoints[mm.currentWaypoint];
        px4.setpoint = this.setpointAt(wp, searchAlt);
        if (this.arrived(wp, searchAlt)) this.setMission(MS.SEARCH, 'Flying the lawnmower pattern');
        break;
      }
      case MS.SEARCH: {
        if (mm.investigate.length && m.investigate_targets) {
          mm.investigating = mm.investigate.shift();
          mm.holdS = 0;
          this.setMission(MS.INVESTIGATE, `Checking target T${mm.investigating.id}`);
          break;
        }
        const wp = mm.waypoints[mm.currentWaypoint];
        px4.setpoint = this.setpointAt(wp, searchAlt);
        mm.detail = `Waypoint ${mm.currentWaypoint + 1} of ${mm.totalWaypoints}`;
        if (mm.toDropPoint) {
          const spot = { lat: this.payload.lat, lon: this.payload.lon };
          px4.setpoint = this.setpointAt(spot, searchAlt);
          mm.detail = 'Flying to the payload drop point';
          if (this.arrived(spot, searchAlt)) {
            mm.toDropPoint = false;
            this.releasePayload(spot, null);
            this.flightCommandReturn('Search complete, payload dropped');
          }
          break;
        }
        if (this.arrived(wp, searchAlt)) {
          mm.currentWaypoint += 1;
          if (mm.currentWaypoint >= mm.totalWaypoints) {
            mm.currentWaypoint = mm.totalWaypoints - 1;
            if (this.payload?.mode === 'point' && !this.payload.released) mm.toDropPoint = true;
            else this.flightCommandReturn('Search complete');
          }
        }
        break;
      }
      case MS.INVESTIGATE: {
        const t = mm.investigating;
        const spot = { lat: t.lat, lon: t.lon };
        px4.setpoint = this.setpointAt(spot, searchAlt);
        if (this.arrived(spot, searchAlt)) {
          mm.holdS += dt;
          mm.detail = `Holding over T${t.id} (${mm.holdS.toFixed(0)}/${m.investigate_hold_s} s)`;
          if (mm.holdS >= m.investigate_hold_s) {
            if (this.payload?.mode === 'first_target' && !this.payload.released) this.releasePayload(spot, t.id);
            mm.investigating = null;
            this.setMission(MS.SEARCH, 'Resuming search');
          }
        }
        break;
      }
      case MS.RETURN:
        if (px4.landed && !px4.armed) {
          this.setMission(MS.COMPLETE, 'Landed and disarmed');
          this.logger.onMissionState(this.missionMsg());
          this.logger.finish();
          this.droneLog('info', `Flight saved: ${this.logger.id}`);
          px4.remaining = 1.0;
          this.droneLog('info', '[SIM] Flight battery swapped for the next flight');
        }
        break;
      default:
        break;
    }
  }

  releasePayload(spot, targetId) {
    Object.assign(this.payload, { released: true, lat: spot.lat, lon: spot.lon, targetId });
    this.logger.onPayloadRelease(spot, targetId);
    this.droneLog('alert', `[SIM] Payload released ${targetId != null ? `over target T${targetId}` : 'at the drop point'}`);
  }

  /** FlightCommand RETURN: hand over to PX4 Return mode. */
  flightCommandReturn(detail) {
    this.px4.nav = PX4_NAV.AUTO_RTL;
    this.setMission(MS.RETURN, detail);
  }

  // ---------------------------------------------------------------- safety_monitor
  safetyTick() {
    if (!FLYING_STATES.includes(this.mm.state)) return;
    const s = this.ersds.safety;
    const px4 = this.px4;
    const dist = distanceM({ lat: px4.lat, lon: px4.lon }, this.home);
    if (px4.remaining * 100 < s.min_battery_percent) this.raise(SAFETY_REASON.LOW_BATTERY, `Battery ${(px4.remaining * 100).toFixed(0)} % < ${s.min_battery_percent} %`);
    else if (dist > s.max_distance_from_home_m) this.raise(SAFETY_REASON.TOO_FAR_FROM_HOME, `${Math.round(dist)} m from home > ${s.max_distance_from_home_m} m`);
    else if (this.simClock > s.max_mission_time_s) this.raise(SAFETY_REASON.MISSION_TIMEOUT, `Mission time ${Math.round(this.simClock)} s > ${s.max_mission_time_s} s`);
  }

  raise(reason, detail, action = SAFETY_ACTION.RETURN) {
    if (this.raised.has(reason)) return;
    this.raised.add(reason);
    const ev = { reason, action, detail };
    this.logger.onSafetyEvent(ev);
    if (this.linkUp) this.addSafetyEvent(ev);
    this.droneLog('error', `Safety event: ${detail} -> ${action === SAFETY_ACTION.LAND ? 'LAND' : 'RETURN'}`);
    if (action === SAFETY_ACTION.LAND) {
      this.px4.nav = PX4_NAV.AUTO_LAND;
      this.setMission(MS.RETURN, `Safety: ${detail}`);
    } else {
      this.flightCommandReturn(`Safety: ${detail}`);
    }
  }

  missionMsg() {
    const mm = this.mm;
    return { state: mm.state, stateName: MISSION_STATE_NAME[mm.state], currentWaypoint: mm.currentWaypoint, totalWaypoints: mm.totalWaypoints, detail: mm.detail };
  }

  // ---------------------------------------------------------------- main loop
  tick(dt, realDt) {
    const px4 = this.px4;
    const wasArmed = px4.armed;
    px4.tick(dt);
    if (wasArmed && !px4.armed) this.droneLog('info', 'PX4: landed, disarmed');
    if (this.mm.state !== MS.IDLE && this.mm.state !== MS.COMPLETE) this.simClock += dt;
    this.missionTick(dt);
    this.safetyTick();

    let frameHits = 0;
    this.perceptionAccum += dt;
    while (this.perceptionAccum >= 0.2) {
      this.perceptionAccum -= 0.2;
      frameHits += this.perception.frame({ lat: px4.lat, lon: px4.lon, altRel: px4.altRel, heading: px4.heading, armed: px4.armed });
    }
    const confirmed = this.perception.confirmed();

    // map_logger: always runs on board, link or not
    if (this.logger.active) {
      this.logger.setClock(this.simClock);
      const fp = narrowestFootprint(this.ersds.cameras, Math.max(px4.altRel, 0.1));
      this.logger.onPosition({ lat: px4.lat, lon: px4.lon, altRel: px4.altRel, heading: px4.heading }, fp, px4.altRel > 3 && SEARCHING_STATES.includes(this.mm.state));
      this.logger.onMissionState(this.missionMsg());
      this.logger.setTargets(confirmed);
      this.writeAccum += realDt;
      if (this.writeAccum >= 1) {
        this.writeAccum = 0;
        this.logger.write();
      }
    }

    // What the ground station hears
    if (!this.linkUp) return;
    this.update('status', { armed: px4.armed, navState: px4.nav, navStateName: px4.navName, failsafe: px4.failsafe, preflightOk: true, landed: px4.landed, rcOk: true });
    if (this.payload) this.update('payload', { ...this.payload });
    this.update('position', { lat: px4.lat, lon: px4.lon, altRel: +px4.altRel.toFixed(2), altMsl: +(this.home.alt + px4.altRel).toFixed(2), heading: +px4.heading.toFixed(1), groundSpeed: +px4.groundSpeed.toFixed(2) });
    this.update('mission', this.missionMsg());
    this.update('thermal', { detections: frameHits });
    this.update('rgb', { detections: frameHits });
    if (confirmed.length !== this.targets.list.length || frameHits) this.setTargets(confirmed);

    this.slowAccum += realDt;
    if (this.slowAccum >= 1) {
      this.slowAccum = 0;
      this.update('battery', { remaining: +px4.remaining.toFixed(3), voltage: px4.voltage, warning: px4.remaining < 0.07 ? 'CRITICAL' : px4.remaining < 0.15 ? 'LOW' : 'NONE' });
      this.update('gps', { fixType: 3, satellites: 12 + Math.floor(Math.random() * 5) });
      this.update('home', { lat: this.home.lat, lon: this.home.lon, alt: this.home.alt });
      this.update('environment', { ambientTempC: +(-4 + Math.sin(Date.now() / 60000) * 0.6).toFixed(1) });
      const prev = this.groups.compute?.remaining ?? 0.95;
      this.update('compute', { remaining: +Math.max(0, prev - 0.0003).toFixed(4), cpuTempC: +(48 + (px4.altRel > 0.3 ? 8 : 0) + Math.random() * 2).toFixed(1) });
    }
  }
}
