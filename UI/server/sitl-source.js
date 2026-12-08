// SITL demo source: the real PX4 autopilot (PX4 SITL, SIH) flies the mission; the UI watches.
//
// Two MAVLink links, as on the real drone:
//   - Telemetry to Mission Control (UDP 14550): the same read-only MavlinkSource that will
//     listen to the SiK radio, plus a demo "cut the link" that drops every packet for N s.
//   - The companion link (UDP 14540, the link the Pi would use): an AUTONOMY STAND-IN that
//     plays mission_manager's role while that node is a stub in the repo. It uploads the
//     lawnmower survey to PX4 as a MAVLink mission, switches to Mission mode and arms, then
//     reports MissionState from PX4's progress. Simulated perception and the flight file run
//     on the real PX4 trajectory.
// Losing the telemetry link does not touch the companion link: PX4 keeps flying, as it would.
//
// Run: npm run demo:sitl   (starts the PX4 SITL container and this source)

import dgram from 'dgram';
import { PassThrough } from 'stream';
import { MavLinkPacketSplitter, MavLinkPacketParser, MavLinkProtocolV2, minimal, common } from 'node-mavlink';
import { MavlinkSource, px4NavState } from './mavlink-source.js';
import { MISSION_STATE as MS, MISSION_STATE_NAME, PX4_NAV, PX4_NAV_STATE, SAFETY_REASON, SAFETY_ACTION } from './ersds.js';
import { planSurvey, narrowestFootprint } from './survey-planner.js';
import { MapLogger } from './map-logger.js';
import { normalizeDrop } from './mission-upload.js';
import { SimPerception, sensorText } from './sim-perception.js';
import { distanceM } from './geo.js';

const REGISTRY = { ...minimal.REGISTRY, ...common.REGISTRY };
const C = common.MavCmd;
const FRAME_REL = common.MavFrame.GLOBAL_RELATIVE_ALT_INT;
const SEARCH_ITEMS_OFFSET = 2; // 0 takeoff, 1 change speed, then the survey waypoints

/** A MAVLink endpoint bound to a local UDP port, replying to whoever talks to it (PX4). */
export class CompanionLink {
  constructor({ port, onMessage, log }) {
    this.protocol = new MavLinkProtocolV2(1, 191); // onboard computer component id
    this.seq = 0;
    this.onMessage = onMessage;
    this.log = log;
    this.acks = new Map();
    this.target = null;
    const input = new PassThrough();
    input.pipe(new MavLinkPacketSplitter()).pipe(new MavLinkPacketParser()).on('data', (p) => this.onPacket(p));
    this.sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    this.sock.on('message', (msg, rinfo) => {
      this.remote = { address: rinfo.address, port: rinfo.port };
      input.write(msg);
    });
    this.sock.on('error', (e) => log('error', `Companion link UDP ${port}: ${e.message}`));
    this.sock.bind(port);
  }

  close() {
    try {
      this.sock.close();
    } catch {}
  }

  onPacket(p) {
    const clazz = REGISTRY[p.header.msgid];
    if (!clazz) return;
    const d = p.protocol.data(p.payload, clazz);
    if (p.header.msgid === 0 && d.autopilot === 12 && !this.target) {
      this.target = { sysid: p.header.sysid, compid: p.header.compid };
      this.requestStreams();
    }
    if (p.header.msgid === 77) this.acks.get(d.command)?.(d.result);
    this.onMessage(p.header.msgid, d);
  }

  send(msg) {
    if (!this.remote) return false;
    this.sock.send(this.protocol.serialize(msg, this.seq++ & 255), this.remote.port, this.remote.address);
    return true;
  }

  commandLong(command, params = []) {
    const m = new common.CommandLong();
    Object.assign(m, { targetSystem: this.target.sysid, targetComponent: this.target.compid, command, confirmation: 0 });
    for (let i = 0; i < 7; i++) m[`_param${i + 1}`] = params[i] ?? 0;
    this.send(m);
  }

  /** COMMAND_LONG and wait for COMMAND_ACK. Resolves with the MAV_RESULT (0 = accepted) or null. */
  command(command, params, ms = 3000) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.acks.delete(command);
        resolve(null);
      }, ms);
      this.acks.set(command, (r) => {
        clearTimeout(timer);
        this.acks.delete(command);
        resolve(r);
      });
      this.commandLong(command, params);
    });
  }

  requestStreams() {
    for (const [id, us] of [[33, 200000], [42, 500000], [1, 1000000]]) this.commandLong(C.SET_MESSAGE_INTERVAL, [id, us]);
  }

  /** MAVLink mission protocol: MISSION_COUNT -> MISSION_REQUEST_INT* -> MISSION_ACK. */
  uploadMission(items, ms = 10000) {
    return new Promise((resolve) => {
      const done = (ok, why) => {
        clearTimeout(timer);
        this.upload = null;
        resolve({ ok, why });
      };
      const timer = setTimeout(() => done(false, 'no answer from PX4 (timeout)'), ms);
      this.upload = { items, done };
      const m = new common.MissionCount();
      Object.assign(m, { targetSystem: this.target.sysid, targetComponent: this.target.compid, count: items.length, missionType: 0, opaqueId: 0 });
      this.send(m);
    });
  }

  onMissionRequest(seq) {
    const it = this.upload?.items[seq];
    if (!it) return;
    const m = new common.MissionItemInt();
    Object.assign(m, {
      targetSystem: this.target.sysid, targetComponent: this.target.compid, seq, frame: it.frame ?? FRAME_REL, command: it.cmd,
      current: 0, autocontinue: 1, param1: it.p1 ?? 0, param2: it.p2 ?? 0, param3: it.p3 ?? 0, param4: it.p4 ?? NaN,
      x: Math.round((it.lat ?? 0) * 1e7), y: Math.round((it.lon ?? 0) * 1e7), z: it.alt ?? 0, missionType: 0,
    });
    this.send(m);
  }
}

export class SitlSource extends MavlinkSource {
  constructor(opts) {
    super(opts);
    this.kind = 'sitl';
    this.label = `${process.env.PX4_LABEL || 'PX4 SITL'} + autonomy stand-in`;
    this.untested = false;
    this.detail = 'Real PX4 autopilot in software (SIH). Mission control logic: stand-in for mission_manager.';
    this.cutUntil = 0;
    this.logger = new MapLogger({ flightsDir: this.config.flightsDir, writtenBy: 'mission_control autonomy stand-in (PX4 SITL)' });
    this.av = { armed: false, nav: null, lat: null, lon: null, altRel: 0, heading: 0, seq: null }; // companion's own view
    this.resetMission();
    this.mm.detail = 'Waiting for a mission';
  }

  get capabilities() {
    return { startMission: true, emergency: true, direct: false, simControls: true, planService: false };
  }

  get linkCut() {
    return Date.now() < this.cutUntil;
  }

  resetMission() {
    this.mm = { state: MS.IDLE, currentWaypoint: 0, totalWaypoints: 0, detail: '', flew: false, startedAt: null };
    this.raised = new Set();
    this.perception = new SimPerception({
      ersds: this.ersds,
      logger: this.logger,
      onConfirm: (c, t) => {
        this.droneLog('alert', `Target T${c.id} confirmed: ${sensorText(t.sensors)}, ${Math.round(t.confidence * 100)} % confidence (simulated perception)`);
        if (this.payload?.mode === 'first_target' && !this.payload.released) this.releasePayload({ lat: c.lat, lon: c.lon }, c.id);
      },
    });
  }

  start() {
    super.start();
    this.companion = new CompanionLink({ port: Number(process.env.COMPANION_PORT || 14540), log: this.log, onMessage: (id, d) => this.onCompanion(id, d) });
    this.loop = setInterval(() => this.tick(), 200);
  }

  stop() {
    super.stop();
    clearInterval(this.loop);
    this.companion?.close();
    this.logger.finish();
  }

  /** Messages "from the drone" only reach the UI while the telemetry link is up. */
  droneLog(level, message) {
    if (!this.linkCut) this.log(level, message);
  }

  // ---------------------------------------------------------------- telemetry link (UI side)
  onPacket(p) {
    if (this.linkCut) return; // demo: radio link cut, every packet lost
    super.onPacket(p);
  }

  // ---------------------------------------------------------------- companion link (drone side)
  onCompanion(id, d) {
    const av = this.av;
    if (id === 0 && d.autopilot === 12) {
      av.armed = (d.baseMode & 128) !== 0;
      av.nav = px4NavState(d.customMode);
    } else if (id === 33) {
      Object.assign(av, { lat: d.lat / 1e7, lon: d.lon / 1e7, altRel: d.relativeAlt / 1000, heading: d.hdg === 65535 ? av.heading : d.hdg / 100 });
      this.onCompanionPosition();
    } else if (id === 42) {
      av.seq = d.seq;
    } else if (id === 51 || id === 40) {
      this.companion.onMissionRequest(d.seq);
    } else if (id === 47 && this.companion.upload) {
      this.companion.upload.done(d.type === 0, `MISSION_ACK ${d.type}`);
    }
  }

  onCompanionPosition() {
    const av = this.av;
    if (!this.logger.active) return;
    const searching = this.mm.state === MS.SEARCH;
    this.perception.frame({ lat: av.lat, lon: av.lon, altRel: av.altRel, heading: av.heading, armed: av.armed });
    this.logger.setClock((Date.now() - this.mm.startedAt) / 1000);
    this.logger.onPosition({ lat: av.lat, lon: av.lon, altRel: av.altRel, heading: av.heading }, narrowestFootprint(this.ersds.cameras, Math.max(av.altRel, 0.1)), searching && av.altRel > 3);
  }

  // ---------------------------------------------------------------- commands
  async command(cmd, payload = {}) {
    if (cmd === 'start_mission') return this.startMission(payload);
    if (cmd === 'sim_link_loss') {
      const s = Math.min(120, Math.max(1, Number(payload.seconds) || 10));
      this.cutUntil = Date.now() + s * 1000;
      this.log('warn', `[DEMO] Telemetry link cut for ${s} s: Mission Control drops every MAVLink packet. PX4 and the companion link keep flying.`);
      return { ok: true, message: `Telemetry link cut for ${s} s` };
    }
    return super.command(cmd, payload); // rtl / land over the telemetry link, as the real UI would
  }

  async startMission({ area, altitudeM, overlap, drop } = {}) {
    if (![MS.IDLE, MS.COMPLETE].includes(this.mm.state)) return { ok: false, message: `Mission already running (${MISSION_STATE_NAME[this.mm.state]})` };
    if (!this.companion?.target) return { ok: false, message: 'Companion link: PX4 not heard on UDP 14540' };
    if (this.av.armed) return { ok: false, message: 'Drone already armed' };
    const res = planSurvey({ area, altitudeM, overlap, cameras: this.ersds.cameras });
    if (!res.ok) return { ok: false, message: `Planning failed: ${res.message}` };
    const home = this.groups.home || { lat: this.av.lat, lon: this.av.lon };
    const d = normalizeDrop(drop);

    this.resetMission();
    this.safetyEvents = [];
    this.setTargets([]);
    this.plan = { area, altitudeM, overlap, drop: d, waypoints: res.waypoints, spacingM: res.spacingM };
    this.payload = { mode: d.mode, released: false, lat: d.lat ?? null, lon: d.lon ?? null, targetId: null };
    this.mm.totalWaypoints = res.waypoints.length;
    this.setMission(MS.PLAN, 'Uploading the survey to PX4');

    const speed = Number(process.env.SITL_MISSION_SPEED || 8);
    const items = [
      { cmd: C.NAV_TAKEOFF, lat: home.lat, lon: home.lon, alt: altitudeM },
      { cmd: C.DO_CHANGE_SPEED, frame: common.MavFrame.MISSION, p1: 1, p2: speed, p3: -1, p4: 0 },
      ...res.waypoints.map((w) => ({ cmd: C.NAV_WAYPOINT, lat: w.lat, lon: w.lon, alt: altitudeM, p2: 2 })),
    ];
    if (d.mode === 'point') items.push({ cmd: C.NAV_WAYPOINT, lat: d.lat, lon: d.lon, alt: altitudeM, p1: 2 }); // hold 2 s over the drop point
    items.push({ cmd: C.NAV_RETURN_TO_LAUNCH, frame: common.MavFrame.MISSION, p4: 0 }); // PX4 rejects RTL in a global frame with x=0 (MISSION_ACK 10)
    this.dropItemSeq = d.mode === 'point' ? items.length - 2 : null;
    this.lastSurveySeq = SEARCH_ITEMS_OFFSET + res.waypoints.length - 1;

    const up = await this.companion.uploadMission(items);
    if (!up.ok) {
      this.setMission(MS.IDLE, `PX4 refused the mission: ${up.why}`);
      return { ok: false, message: `PX4 refused the mission upload (${up.why})` };
    }
    const mode = await this.companion.command(C.DO_SET_MODE, [1, 4, 4]); // custom, AUTO, MISSION
    const arm = await this.companion.command(C.COMPONENT_ARM_DISARM, [1]);
    if (arm !== 0) {
      this.setMission(MS.IDLE, `PX4 refused to arm (result ${arm})`);
      return { ok: false, message: `Mission uploaded (${items.length} items) but PX4 refused to arm (result ${arm}, mode result ${mode}). Check PX4 pre-arm checks.` };
    }
    this.mm.startedAt = Date.now();
    this.perception.placeObjects(area);
    const id = this.logger.begin({ home, area, searchAltitudeM: altitudeM, waypoints: res.waypoints, drop: d.mode === 'none' ? null : d });
    this.setMission(MS.TAKEOFF, `PX4 flying the uploaded mission (${items.length} items), log ${id}`);
    return { ok: true, message: `PX4 accepted the mission (${items.length} items) and armed` };
  }

  setMission(state, detail) {
    if (state !== this.mm.state) this.droneLog(state === MS.RETURN ? 'warn' : 'info', `Mission: ${MISSION_STATE_NAME[state]}${detail ? ` (${detail})` : ''}`);
    this.mm.state = state;
    this.mm.detail = detail;
  }

  releasePayload(spot, targetId) {
    Object.assign(this.payload, { released: true, lat: spot.lat, lon: spot.lon, targetId });
    this.logger.onPayloadRelease(spot, targetId);
    this.droneLog('alert', `[SIM] Payload released ${targetId != null ? `over target T${targetId}` : 'at the drop point'}`);
  }

  // ---------------------------------------------------------------- mission_manager stand-in
  tick() {
    const mm = this.mm;
    const av = this.av;
    const flying = [MS.TAKEOFF, MS.TRANSIT, MS.SEARCH, MS.INVESTIGATE].includes(mm.state);
    if (av.armed && av.altRel > 1) mm.flew = true;
    if (flying && av.nav === PX4_NAV.AUTO_MISSION) mm.sawMission = true; // ignore the mode heard before PX4 switched

    const missionDone = av.seq != null && av.seq >= (this.dropItemSeq ?? this.lastSurveySeq);
    if (flying && mm.sawMission && av.nav === PX4_NAV.AUTO_RTL && missionDone) {
      this.setMission(MS.RETURN, 'Search complete: PX4 returning home');
    } else if (flying && mm.sawMission && av.nav != null && av.nav !== PX4_NAV.AUTO_MISSION && av.nav !== PX4_NAV.AUTO_TAKEOFF) {
      this.setMission(MS.RETURN, `PX4 left the mission (${PX4_NAV_STATE[av.nav] || av.nav}): operator or safety pilot took over`);
    } else if (mm.state === MS.TAKEOFF && av.seq != null && av.seq >= SEARCH_ITEMS_OFFSET && av.altRel > 3) {
      this.setMission(MS.SEARCH, 'Flying the lawnmower pattern');
    } else if (mm.state === MS.SEARCH) {
      mm.currentWaypoint = Math.min(mm.totalWaypoints - 1, Math.max(0, (av.seq ?? SEARCH_ITEMS_OFFSET) - SEARCH_ITEMS_OFFSET));
      mm.detail = this.dropItemSeq != null && av.seq === this.dropItemSeq ? 'Flying to the payload drop point' : `Waypoint ${mm.currentWaypoint + 1} of ${mm.totalWaypoints}`;
      if (this.dropItemSeq != null && av.seq > this.dropItemSeq && !this.payload.released) this.releasePayload({ lat: this.payload.lat, lon: this.payload.lon }, null);
      if (av.seq != null && av.seq > (this.dropItemSeq ?? this.lastSurveySeq)) this.setMission(MS.RETURN, 'Search complete: PX4 returning home');
    }
    if (mm.state === MS.RETURN && !av.armed && mm.flew) {
      this.setMission(MS.COMPLETE, 'Landed and disarmed');
      this.logger.onMissionState(this.missionMsg());
      this.logger.finish();
      this.droneLog('info', `Flight saved: ${this.logger.id}`);
    }
    this.safetyTick();

    if (this.logger.active) {
      this.logger.onMissionState(this.missionMsg());
      this.logger.setTargets(this.perception.confirmed());
      this.writeAccum = (this.writeAccum || 0) + 0.2;
      if (this.writeAccum >= 1) {
        this.writeAccum = 0;
        this.logger.write();
      }
    }

    // What reaches the UI (frozen while the link is cut)
    if (this.linkCut || !this.companion?.target) return;
    this.update('mission', this.missionMsg());
    const hb = { detections: 0 };
    this.update('thermal', hb);
    this.update('rgb', hb);
    if (this.payload) this.update('payload', { ...this.payload });
    const confirmed = this.perception.confirmed();
    if (confirmed.length !== this.targets.list.length) this.setTargets(confirmed);
  }

  /** safety_monitor stand-in: low battery or too far -> Return, through the companion link. */
  safetyTick() {
    if (![MS.TAKEOFF, MS.SEARCH].includes(this.mm.state)) return;
    const s = this.ersds.safety;
    const bat = this.groups.battery?.remaining;
    const home = this.groups.home;
    let reason = null;
    let detail = '';
    if (bat != null && bat * 100 < s.min_battery_percent) {
      reason = SAFETY_REASON.LOW_BATTERY;
      detail = `Battery ${Math.round(bat * 100)} % < ${s.min_battery_percent} %`;
    } else if (home && this.av.lat != null && distanceM(home, { lat: this.av.lat, lon: this.av.lon }) > s.max_distance_from_home_m) {
      reason = SAFETY_REASON.TOO_FAR_FROM_HOME;
      detail = 'Too far from home';
    }
    if (reason == null || this.raised.has(reason)) return;
    this.raised.add(reason);
    const ev = { reason, action: SAFETY_ACTION.RETURN, detail };
    this.logger.onSafetyEvent(ev);
    if (!this.linkCut) this.addSafetyEvent(ev);
    this.droneLog('error', `Safety event: ${detail} -> RETURN`);
    this.companion.commandLong(C.NAV_RETURN_TO_LAUNCH);
  }

  missionMsg() {
    const mm = this.mm;
    return { state: mm.state, stateName: MISSION_STATE_NAME[mm.state], currentWaypoint: mm.currentWaypoint, totalWaypoints: mm.totalWaypoints, detail: mm.detail };
  }
}
