// Common behaviour for every data source (sim, mavlink, rosbridge).
//
// A source fills named data groups with update(name, data). Each group is stamped
// with the server time it was received, so the UI can show its age and grey it
// out when stale (NF3). If nothing arrives for linkTimeoutMs the link is marked
// lost (T4); the next message marks it restored. A source never sends anything to
// the drone because of a link change: the mission is not the UI's to interrupt.
//
// Snapshot format: see README.md ("WebSocket protocol").

import { distanceM } from './geo.js';

export class SourceBase {
  constructor({ kind, label, config, ersds, log }) {
    this.kind = kind;
    this.label = label;
    this.config = config;
    this.ersds = ersds;
    this.log = log || (() => {});
    this.untested = false; // set by adapters not yet validated against real hardware
    this.detail = '';
    this.groups = {};
    this.link = { connected: false, lastRxAt: null, lostSince: null, everConnected: false };
    this.targets = { t: null, list: [] };
    this.safetyEvents = [];
    this.plan = null; // last plan sent with start_mission: { area, altitudeM, overlap, waypoints, drop }
    this.uploaded = null; // validated plan waiting for Start (midterm Fig. 7 state "Uploaded")
    this.track = [];
    this.flight = null; // { id, startedAt } for the live track, starts on arming
    this.linkTimer = setInterval(() => this.checkLink(), 250);
  }

  // ---------- capabilities and commands (overridden by sources) ----------
  get capabilities() {
    return { startMission: false, emergency: false, direct: false, simControls: false, planService: false };
  }

  async command(cmd) {
    return { ok: false, message: `${cmd} is not supported by the ${this.kind} source` };
  }

  /** Plan preview. Sources with a real planner service override this. */
  async planSurvey() {
    return null; // null = use the local planner
  }

  start() {}

  stop() {
    clearInterval(this.linkTimer);
  }

  // ---------- data in ----------
  update(name, data) {
    const now = Date.now();
    const prev = this.groups[name];
    this.groups[name] = { ...data, t: now };
    this.markRx(now);
    if (name === 'status' && prev && prev.armed !== data.armed) this.onArmChange(data.armed);
    if (name === 'status' && !prev && data.armed) this.onArmChange(true);
    if (name === 'position') this.recordTrack(data);
  }

  setTargets(list) {
    this.targets = { t: Date.now(), list };
    this.markRx();
  }

  addSafetyEvent(ev) {
    this.safetyEvents.push({ ...ev, t: Date.now() });
    this.markRx();
  }

  markRx(now = Date.now()) {
    if (!this.link.connected) {
      if (this.link.lostSince) this.log('info', `Link restored after ${((now - this.link.lostSince) / 1000).toFixed(0)} s`);
      else this.log('info', `Link up (${this.label})`);
    }
    this.link.connected = true;
    this.link.everConnected = true;
    this.link.lastRxAt = now;
    this.link.lostSince = null;
  }

  /** Called by the transport when it knows the link is down (socket closed, port error). */
  markDown(reason) {
    if (this.link.connected) {
      this.link.connected = false;
      this.link.lostSince = this.link.lastRxAt || Date.now();
      this.log('error', `Link lost: ${reason}. The drone continues on its own; RC transmitter and PX4 failsafes stay in charge.`);
    }
  }

  checkLink() {
    if (this.link.connected && Date.now() - this.link.lastRxAt > this.config.linkTimeoutMs) {
      this.markDown(`no data for ${(this.config.linkTimeoutMs / 1000).toFixed(0)} s`);
    }
  }

  // ---------- live track ----------
  onArmChange(armed) {
    if (armed) {
      const startedAt = Date.now();
      this.flight = { id: `live-${startedAt}`, startedAt };
      this.track = [];
      this.log('info', 'Armed');
    } else {
      this.log('info', 'Disarmed');
    }
  }

  recordTrack(p) {
    if (!this.groups.status?.armed || !Number.isFinite(p.lat) || (p.lat === 0 && p.lon === 0)) return;
    const last = this.track[this.track.length - 1];
    if (!last || distanceM(last, p) > 2) this.track.push({ lat: p.lat, lon: p.lon, alt: +(p.altRel ?? 0).toFixed(1) });
  }

  // ---------- out ----------
  snapshot() {
    const g = this.groups;
    return {
      source: {
        kind: this.kind,
        label: this.label,
        detail: this.detail,
        untested: this.untested,
        ...this.link,
      },
      capabilities: this.capabilities,
      vehicle: {
        status: g.status || null, // { armed, navState, navStateName, failsafe, preflightOk, landed }
        position: g.position || null, // { lat, lon, altRel, altMsl, heading, groundSpeed }
        battery: g.battery || null, // { remaining (0..1), voltage, warning }
        gps: g.gps || null, // { fixType, satellites }
        home: g.home || null, // { lat, lon, alt }
        environment: g.environment || null, // { ambientTempC }
      },
      compute: g.compute || null, // { remaining (0..1), cpuTempC } — proposed topics
      perception: { thermal: g.thermal || null, rgb: g.rgb || null }, // detection heartbeats
      mission: g.mission || null, // MissionState: { state, stateName, currentWaypoint, totalWaypoints, detail }
      targets: this.targets,
      safetyEvents: this.safetyEvents.slice(-20),
      plan: this.plan,
      uploaded: this.uploaded,
      payload: g.payload || null, // { mode, released, lat, lon, targetId }
      flight: this.flight,
      trackLength: this.track.length,
    };
  }
}
