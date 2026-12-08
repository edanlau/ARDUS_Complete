// MAVLink source: PX4 over the SiK telemetry radio (TELEM1, 57600 baud), READ-ONLY.
//
// *** NOT VALIDATED against PX4 SITL or the real Pixhawk. Tested only with
// *** synthetic MAVLink packets (test/mavlink-source.test.js). See README.md.
//
// Read-only means passive: this adapter sends nothing at all (no GCS heartbeat,
// no stream requests, no mission upload, no mode change). It only listens to
// what PX4 streams on TELEM1 anyway. The only exception is RTL and Land, sent as
// COMMAND_LONG when the operator clicks them and ENABLE_EMERGENCY_CMDS=true.
//
// What MAVLink cannot show: mission_manager state, targets and perception
// heartbeats live on the Pi (ROS 2), not on PX4. Use the rosbridge source for those.
//
// Connection (env MAVLINK):
//   serial:COM5:57600            SiK radio on Windows (Linux: serial:/dev/ttyUSB0:57600)
//   udp:14550                    listen on UDP (PX4 SITL, mavlink-router, MAVProxy)
// Only one program can open a serial port: to run QGroundControl at the same time,
// share the radio through mavlink-router or MAVProxy and use udp: here.

import dgram from 'dgram';
import { PassThrough } from 'stream';
import { MavLinkPacketSplitter, MavLinkPacketParser, MavLinkProtocolV2, minimal, common } from 'node-mavlink';
import { SourceBase } from './source-base.js';
import { PX4_NAV, PX4_NAV_STATE } from './ersds.js';

const REGISTRY = { ...minimal.REGISTRY, ...common.REGISTRY };
const AUTOPILOT_PX4 = 12;
const MAV_TYPE_GCS = 6;
const ARMED_FLAG = 128;
const MAV_STATE = { CRITICAL: 5, EMERGENCY: 6 };
const ACK = { 0: 'accepted', 1: 'temporarily rejected', 2: 'denied', 3: 'unsupported', 4: 'failed', 5: 'in progress', 6: 'cancelled' };
const CMD = { rtl: common.MavCmd.NAV_RETURN_TO_LAUNCH, land: common.MavCmd.NAV_LAND };

// PX4 custom_mode (main << 16 | sub << 24) -> vehicle_status nav_state, so every source reports the same names.
const PX4_MAIN = { 1: PX4_NAV.MANUAL, 2: PX4_NAV.ALTCTL, 3: PX4_NAV.POSCTL, 5: PX4_NAV.ACRO, 6: PX4_NAV.OFFBOARD, 7: PX4_NAV.STAB };
const PX4_AUTO_SUB = { 2: PX4_NAV.AUTO_TAKEOFF, 3: PX4_NAV.AUTO_LOITER, 4: PX4_NAV.AUTO_MISSION, 5: PX4_NAV.AUTO_RTL, 6: PX4_NAV.AUTO_LAND, 8: PX4_NAV.AUTO_FOLLOW_TARGET, 9: PX4_NAV.AUTO_PRECLAND };

export function px4NavState(customMode) {
  const main = (customMode >> 16) & 0xff;
  const sub = (customMode >> 24) & 0xff;
  if (main === 4) return PX4_AUTO_SUB[sub] ?? null;
  return PX4_MAIN[main] ?? null;
}

export class MavlinkSource extends SourceBase {
  constructor(opts) {
    const conn = opts.config.mavlink;
    super({ kind: 'mavlink', label: `MAVLink (${conn.startsWith('serial') ? 'SiK radio' : 'UDP'}, read-only)`, ...opts });
    this.untested = true; // validated against PX4 SITL (v1.18.0), not yet against the Pixhawk
    this.connection = conn;
    this.detail = `Validated against PX4 SITL v1.18.0 only, not yet the real Pixhawk. ${this.connection}`;
    this.protocol = new MavLinkProtocolV2(255, 190); // same GCS ids as QGroundControl
    this.seq = 0;
    this.target = null; // { sysid, compid } of the autopilot
    this.pendingAcks = new Map();
    this.sentPackets = 0;
  }

  get capabilities() {
    return { startMission: false, emergency: true, direct: false, simControls: false, planService: false };
  }

  start() {
    this.open();
  }

  stop() {
    super.stop();
    this.stopped = true;
    clearTimeout(this.reopenTimer);
    try {
      this.port?.close();
      this.sock?.close();
    } catch {
      // already closed
    }
  }

  // ---------------------------------------------------------------- transport
  makeParser() {
    const input = new PassThrough();
    input.pipe(new MavLinkPacketSplitter()).pipe(new MavLinkPacketParser()).on('data', (p) => this.onPacket(p));
    return input;
  }

  open() {
    const parts = this.connection.split(':');
    const kind = parts[0];
    if (kind === 'udp') {
      const input = this.makeParser();
      this.sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      this.sock.on('message', (msg, rinfo) => {
        this.remote = { address: rinfo.address, port: rinfo.port };
        input.write(msg);
      });
      this.sock.on('error', (e) => this.log('error', `MAVLink UDP: ${e.message}`));
      this.sock.bind(Number(parts[1]), () => this.log('info', `Listening for MAVLink on UDP ${this.sock.address().port}`));
      this.write = (buf) => this.remote && this.sock.send(buf, this.remote.port, this.remote.address);
    } else if (kind === 'serial') {
      const baudRate = Number(parts.pop());
      const path = parts.slice(1).join(':');
      this.write = null;
      import('serialport')
        .then(({ SerialPort }) => {
          const input = this.makeParser();
          const port = new SerialPort({ path, baudRate });
          this.port = port;
          port.on('open', () => this.log('info', `Serial port ${path} open (${baudRate} baud), listening`));
          port.on('data', (d) => input.write(d));
          port.on('error', (e) => this.log('error', `Serial port ${path}: ${e.message}`));
          port.on('close', () => {
            this.markDown(`serial port ${path} closed`);
            this.scheduleReopen();
          });
          this.write = (buf) => port.write(buf);
        })
        .catch((e) => this.log('error', `serialport unavailable: ${e.message}`));
      // If the port never opens (radio unplugged), try again.
      this.reopenTimer = setTimeout(() => {
        if (!this.port?.isOpen) this.scheduleReopen(0);
      }, 3000);
    } else {
      throw new Error(`Invalid MAVLINK connection "${this.connection}" (use serial:COM5:57600 or udp:14550)`);
    }
  }

  scheduleReopen(delay = 3000) {
    if (this.stopped) return;
    clearTimeout(this.reopenTimer);
    this.reopenTimer = setTimeout(() => {
      if (this.stopped || this.port?.isOpen) return;
      this.port?.removeAllListeners();
      this.open();
    }, delay);
  }

  send(msg) {
    if (!this.write) return false;
    this.write(this.protocol.serialize(msg, this.seq++ & 255));
    this.sentPackets++;
    return true;
  }

  // ---------------------------------------------------------------- incoming
  onPacket(packet) {
    const clazz = REGISTRY[packet.header.msgid];
    if (!clazz) return;
    const d = packet.protocol.data(packet.payload, clazz);
    const { sysid, compid } = packet.header;

    if (packet.header.msgid === 0) {
      if (d.type === MAV_TYPE_GCS || d.autopilot === 8) return; // other ground stations, companion components
      if (!this.target) this.log('info', `Autopilot found: ${d.autopilot === AUTOPILOT_PX4 ? 'PX4' : `autopilot type ${d.autopilot} (expected PX4)`}, system ${sysid}`);
      this.target = { sysid, compid };
      const nav = d.autopilot === AUTOPILOT_PX4 ? px4NavState(d.customMode) : null;
      const prevName = this.groups.status?.navStateName;
      const navStateName = nav != null ? PX4_NAV_STATE[nav] : `MODE_${d.customMode}`;
      if (prevName && prevName !== navStateName) this.log('info', `PX4 mode: ${navStateName}`);
      this.update('status', {
        armed: (d.baseMode & ARMED_FLAG) !== 0,
        navState: nav,
        navStateName,
        failsafe: d.systemStatus === MAV_STATE.CRITICAL || d.systemStatus === MAV_STATE.EMERGENCY,
        preflightOk: this.preflightOk ?? null,
        landed: this.landed ?? null,
        rcOk: this.rcOk ?? null,
      });
      return;
    }
    if (this.target && sysid !== this.target.sysid) return;

    switch (packet.header.msgid) {
      case 33: // GLOBAL_POSITION_INT
        this.update('position', {
          lat: d.lat / 1e7,
          lon: d.lon / 1e7,
          altRel: d.relativeAlt / 1000,
          altMsl: d.alt / 1000,
          heading: d.hdg === 65535 ? null : d.hdg / 100,
          groundSpeed: Math.hypot(d.vx, d.vy) / 100,
        });
        break;
      case 1: { // SYS_STATUS
        // Only sensors that are present count (PX4 SITL flags a missing RC receiver as enabled but
        // unhealthy). RC has its own checklist item. PX4 also reports its overall pre-arm result
        // in the PREARM_CHECK health bit. Checked against PX4 SITL v1.18.0 on 2026-11-29.
        const RC = 0x10000; // MAV_SYS_STATUS_SENSOR_RC_RECEIVER
        const PREARM = 0x10000000; // MAV_SYS_STATUS_PREARM_CHECK
        const failing = d.onboardControlSensorsPresent & d.onboardControlSensorsEnabled & ~d.onboardControlSensorsHealth & ~RC & ~PREARM;
        const prearmReported = (d.onboardControlSensorsEnabled | d.onboardControlSensorsHealth) & PREARM;
        this.preflightOk = failing === 0 && (!prearmReported || (d.onboardControlSensorsHealth & PREARM) !== 0);
        this.rcOk = d.onboardControlSensorsPresent & RC ? (d.onboardControlSensorsHealth & RC) !== 0 : null;
        if (!this.groups.battery?.fromBatteryStatus) {
          this.update('battery', { remaining: d.batteryRemaining >= 0 ? d.batteryRemaining / 100 : null, voltage: d.voltageBattery === 65535 ? null : d.voltageBattery / 1000, warning: null });
        }
        break;
      }
      case 147: // BATTERY_STATUS, id 0 = flight battery
        if (d.id === 0) {
          const cells = (d.voltages || []).filter((v) => v !== 65535);
          this.update('battery', {
            remaining: d.batteryRemaining >= 0 ? d.batteryRemaining / 100 : null,
            voltage: cells.length ? cells.reduce((a, b) => a + b, 0) / 1000 : null,
            warning: null,
            fromBatteryStatus: true,
          });
        }
        break;
      case 24: // GPS_RAW_INT
        this.update('gps', { fixType: d.fixType, satellites: d.satellitesVisible === 255 ? null : d.satellitesVisible });
        break;
      case 242: // HOME_POSITION
        this.update('home', { lat: d.latitude / 1e7, lon: d.longitude / 1e7, alt: d.altitude / 1000 });
        break;
      case 245: // EXTENDED_SYS_STATE: landed_state 1 = on ground
        this.landed = d.landedState === 1;
        break;
      case 29: // SCALED_PRESSURE: barometer temperature, a rough ambient reading
        this.update('environment', { ambientTempC: d.temperature / 100 });
        break;
      case 253: { // STATUSTEXT
        const level = d.severity <= 3 ? 'error' : d.severity === 4 ? 'warn' : 'info';
        this.log(level, `[PX4] ${String(d.text).replace(/\0/g, '')}`);
        break;
      }
      case 77: { // COMMAND_ACK
        const p = this.pendingAcks.get(d.command);
        if (p) {
          this.pendingAcks.delete(d.command);
          p(d.result);
        }
        break;
      }
      default:
        break;
    }
  }

  // ---------------------------------------------------------------- emergency commands only
  commandLong(command, params, confirmation) {
    const m = new common.CommandLong();
    m.targetSystem = this.target.sysid;
    m.targetComponent = this.target.compid;
    m.command = command;
    m.confirmation = confirmation;
    for (let i = 0; i < 7; i++) m[`_param${i + 1}`] = params[i] ?? 0;
    return this.send(m);
  }

  waitAck(command, ms) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingAcks.delete(command);
        resolve(null);
      }, ms);
      this.pendingAcks.set(command, (result) => {
        clearTimeout(timer);
        resolve(result);
      });
    });
  }

  async command(cmd) {
    if (cmd !== 'rtl' && cmd !== 'land') return { ok: false, message: `${cmd}: the MAVLink source is read-only` };
    if (!this.target) return { ok: false, message: 'No autopilot heard yet' };
    const id = CMD[cmd];
    const params = cmd === 'land' ? [0, 0, 0, NaN, NaN, NaN, NaN] : [];
    for (let attempt = 0; attempt < 2; attempt++) {
      const ack = this.waitAck(id, 2500);
      if (!this.commandLong(id, params, attempt)) return { ok: false, message: 'Link not writable' };
      const result = await ack;
      if (result != null) {
        const ok = result === 0 || result === 5;
        return { ok, message: `${cmd.toUpperCase()} ${ACK[result] || `result ${result}`} by PX4` };
      }
    }
    return { ok: false, message: `${cmd.toUpperCase()}: no acknowledgement from PX4 (sent twice). Use the RC transmitter.` };
  }
}
