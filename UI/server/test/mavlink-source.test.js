// The MAVLink adapter against SYNTHETIC packets (built with node-mavlink) over UDP.
// This checks decoding and the read-only behaviour; it does NOT validate the adapter
// against PX4 SITL or the Pixhawk (stream rates on TELEM1, field quirks).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'dgram';
import { MavLinkProtocolV2, MavLinkPacketSplitter, MavLinkPacketParser, minimal, common } from 'node-mavlink';
import { PassThrough } from 'stream';
import { MavlinkSource, px4NavState } from '../mavlink-source.js';
import { testConfig, testErsds, waitFor, sleep } from './helpers.js';

const px4Mode = (main, sub = 0) => (main << 16) | (sub << 24);

test('PX4 custom_mode maps to vehicle_status nav_state names', () => {
  assert.equal(px4NavState(px4Mode(6)), 14); // OFFBOARD
  assert.equal(px4NavState(px4Mode(4, 5)), 5); // AUTO.RTL
  assert.equal(px4NavState(px4Mode(4, 6)), 18); // AUTO.LAND
  assert.equal(px4NavState(px4Mode(3)), 2); // POSCTL
});

test('mavlink source: passive decoding, then RTL only when asked', async (t) => {
  const port = 14000 + Math.floor(Math.random() * 1000);
  const src = new MavlinkSource({ config: testConfig({ mavlink: `udp:${port}`, linkTimeoutMs: 400 }), ersds: testErsds('mission.yaml'), log: () => {} });
  src.start();

  const fc = dgram.createSocket('udp4');
  const fcProto = new MavLinkProtocolV2(1, 1); // the "autopilot"
  let seq = 0;
  const received = [];
  const input = new PassThrough();
  input.pipe(new MavLinkPacketSplitter()).pipe(new MavLinkPacketParser()).on('data', (p) => received.push(p));
  fc.on('message', (m) => input.write(m));
  await new Promise((r) => fc.bind(0, r));
  t.after(() => {
    src.stop();
    fc.close();
  });
  const send = (msg) => fc.send(fcProto.serialize(msg, seq++ & 255), port, '127.0.0.1');

  const hb = new minimal.Heartbeat();
  Object.assign(hb, { type: 2, autopilot: 12, baseMode: 128 | 1, customMode: px4Mode(6), systemStatus: 4, mavlinkVersion: 3 });
  const gp = new common.GlobalPositionInt();
  Object.assign(gp, { timeBootMs: 1, lat: 473980000, lon: 85460000, alt: 508000, relativeAlt: 20000, vx: 300, vy: 400, vz: 0, hdg: 9000 });
  const sys = new common.SysStatus();
  Object.assign(sys, { onboardControlSensorsPresent: 7, onboardControlSensorsEnabled: 7, onboardControlSensorsHealth: 7, voltageBattery: 15400, currentBattery: -1, batteryRemaining: 72, dropRateComm: 0 });
  const gps = new common.GpsRawInt();
  Object.assign(gps, { fixType: 3, satellitesVisible: 14, lat: 0, lon: 0, alt: 0, eph: 0, epv: 0, vel: 0, cog: 0 });

  for (let i = 0; i < 3; i++) {
    send(hb);
    send(gp);
    send(sys);
    send(gps);
    await sleep(50);
  }
  await waitFor(() => src.snapshot().vehicle.gps && src.snapshot().vehicle.battery);
  const s = src.snapshot();
  assert.equal(s.vehicle.status.armed, true);
  assert.equal(s.vehicle.status.navStateName, 'OFFBOARD');
  assert.equal(s.vehicle.status.preflightOk, true);
  assert.equal(s.vehicle.position.altRel, 20);
  assert.equal(s.vehicle.position.groundSpeed, 5);
  assert.equal(s.vehicle.position.heading, 90);
  assert.equal(s.vehicle.battery.remaining, 0.72);
  assert.equal(s.vehicle.gps.satellites, 14);
  assert.equal(s.mission, null, 'mission_manager is not visible over MAVLink');
  assert.equal(s.source.untested, true);

  // Read-only: nothing sent so far (no heartbeat, no stream request)
  assert.equal(src.sentPackets, 0);
  assert.equal(received.length, 0);

  // Read-only: anything other than RTL/Land is refused by the adapter itself
  assert.equal((await src.command('arm')).ok, false);
  assert.equal(src.sentPackets, 0);

  // RTL: one COMMAND_LONG to the autopilot, answered with COMMAND_ACK
  const pending = src.command('rtl');
  await waitFor(() => received.length > 0);
  const p = received[0];
  assert.equal(p.header.msgid, 76);
  const cl = p.protocol.data(p.payload, common.CommandLong);
  assert.equal(cl.command, common.MavCmd.NAV_RETURN_TO_LAUNCH);
  assert.equal(cl.targetSystem, 1);
  const ack = new common.CommandAck();
  Object.assign(ack, { command: cl.command, result: 0 });
  send(ack);
  const r = await pending;
  assert.equal(r.ok, true, r.message);

  // Silence -> link lost, and still nothing sent
  const before = src.sentPackets;
  await waitFor(() => (src.checkLink(), !src.link.connected), 2000);
  assert.equal(src.sentPackets, before);
});
