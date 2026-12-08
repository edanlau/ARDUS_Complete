// The rosbridge adapter against a FAKE rosbridge server that speaks the rosbridge
// v2 JSON protocol. This checks topic names, message mapping and service calls;
// it does NOT prove the adapter works with the real Pi (QoS, PX4 message versions).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocketServer } from 'ws';
import { RosbridgeSource } from '../rosbridge-source.js';
import { testConfig, testErsds, waitFor } from './helpers.js';

const TOPICS = [
  '/fmu/out/vehicle_status_v1', '/fmu/out/vehicle_global_position', '/fmu/out/vehicle_local_position_v1',
  '/fmu/out/battery_status_v1', '/fmu/out/vehicle_gps_position', '/fmu/out/home_position_v1',
  '/autonomy/mission_state', '/autonomy/safety_event', '/perception/targets',
  '/perception/rgb/detections', '/perception/thermal/detections',
];

function fakeRosbridge() {
  const wss = new WebSocketServer({ port: 0 });
  const state = { subs: new Map(), calls: [], sockets: [] };
  wss.on('connection', (ws) => {
    state.sockets.push(ws);
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.op === 'subscribe') state.subs.set(m.topic, m);
      if (m.op === 'call_service') {
        state.calls.push(m);
        const reply = (values, result = true) => ws.send(JSON.stringify({ op: 'service_response', id: m.id, service: m.service, values, result }));
        m.service = `/${m.service.replace(/^\//, '')}`; // roslib calls "rosapi/topics" (relative); rosbridge resolves it
        if (m.service === '/rosapi/topics') reply({ topics: TOPICS, types: TOPICS.map(() => '') });
        else if (m.service === '/autonomy/flight_command') reply({ success: true, message: 'handed over to PX4' });
        else if (m.service === '/autonomy/plan_survey') reply({ success: true, message: '2 tracks', waypoints: { poses: [{ position: { x: 0, y: 0 } }, { position: { x: 100, y: 0 } }] } });
        else reply('Service does not exist', false);
      }
    });
  });
  const publish = (topic, msg) => state.sockets.forEach((s) => s.send(JSON.stringify({ op: 'publish', topic, msg })));
  return { wss, state, publish, port: () => wss.address().port };
}

test('rosbridge source: resolves PX4 topic suffixes, maps messages, calls services', async (t) => {
  const fake = fakeRosbridge();
  await new Promise((r) => fake.wss.once('listening', r));
  const logs = [];
  const src = new RosbridgeSource({
    config: testConfig({ rosbridgeUrl: `ws://127.0.0.1:${fake.port()}`, linkTimeoutMs: 400 }),
    ersds: testErsds('mission.yaml'),
    log: (level, message) => logs.push({ level, message }),
  });
  t.after(() => {
    src.stop();
    fake.wss.close();
  });
  src.start();

  await waitFor(() => fake.state.subs.has('/perception/thermal/detections'));
  assert.ok(fake.state.subs.has('/fmu/out/vehicle_status_v1'), 'versioned PX4 topic resolved');
  assert.ok(fake.state.subs.has('/autonomy/mission_state'));
  assert.equal(fake.state.subs.get('/fmu/out/vehicle_status_v1').type, 'px4_msgs/msg/VehicleStatus');

  fake.publish('/fmu/out/vehicle_status_v1', { arming_state: 2, nav_state: 14, failsafe: false, pre_flight_checks_pass: true });
  fake.publish('/fmu/out/vehicle_local_position_v1', { z: -20, vx: 3, vy: 4, heading: Math.PI / 2, ref_lat: 47.3977, ref_lon: 8.5456 });
  fake.publish('/fmu/out/vehicle_global_position', { lat: 47.398, lon: 8.546, alt: 508 });
  fake.publish('/fmu/out/battery_status_v1', { remaining: 0.72, voltage_v: 15.4, warning: 0 });
  fake.publish('/autonomy/mission_state', { state: 4, current_waypoint: 3, total_waypoints: 12, detail: 'searching' });
  fake.publish('/perception/targets', { targets: [{ id: 1, latitude: 47.3981, longitude: 8.5461, position_uncertainty_m: 1.2, confidence: 0.8, sensors: 3, hit_count: 4, first_seen: { sec: 1, nanosec: 0 }, last_seen: { sec: 2, nanosec: 0 }, snapshot_file: '' }] });
  fake.publish('/autonomy/safety_event', { reason: 1, action: 1, detail: 'battery 29 %' });
  fake.publish('/perception/thermal/detections', { detections: [] });

  await waitFor(() => src.snapshot().targets.list.length === 1 && src.snapshot().vehicle.battery && src.snapshot().safetyEvents.length);
  const s = src.snapshot();
  assert.equal(s.vehicle.status.armed, true);
  assert.equal(s.vehicle.status.navStateName, 'OFFBOARD');
  assert.equal(s.vehicle.position.altRel, 20);
  assert.equal(s.vehicle.position.groundSpeed, 5);
  assert.equal(s.vehicle.position.heading, 90);
  assert.equal(s.vehicle.battery.remaining, 0.72);
  assert.equal(s.mission.stateName, 'SEARCH');
  assert.equal(s.mission.totalWaypoints, 12);
  assert.equal(s.targets.list[0].sensors, 3);
  assert.equal(s.safetyEvents[0].reason, 1);
  assert.ok(s.perception.thermal.t);
  assert.equal(s.source.untested, true);
  assert.equal(s.source.connected, true);

  // RTL goes through the existing FlightCommand service, RETURN = 2
  const rtl = await src.command('rtl');
  assert.equal(rtl.ok, true);
  assert.deepEqual(fake.state.calls.find((c) => c.service === '/autonomy/flight_command').args, { command: 2 });

  // Plan preview from the Pi's planner, ENU -> lat/lon around the PX4 origin
  const plan = await src.planSurvey({ area: [{ lat: 47.398, lon: 8.546 }, { lat: 47.398, lon: 8.547 }, { lat: 47.399, lon: 8.547 }], altitudeM: 20, overlap: 0.2 });
  assert.equal(plan.planner, 'pi');
  assert.equal(plan.waypoints.length, 2);
  assert.ok(Math.abs(plan.lengthM - 100) < 1);

  // Start mission: the proposed service does not exist on this fake Pi
  const start = await src.command('start_mission', { area: [], altitudeM: 20, overlap: 0.2 });
  assert.equal(start.ok, false);
  assert.match(start.message, /PROPOSED/);

  // Link loss: rosbridge goes away -> link marked down, no command sent
  const droneCalls = () => fake.state.calls.filter((c) => c.service !== '/rosapi/topics').length;
  const callsBefore = droneCalls();
  fake.state.sockets.forEach((ws) => ws.terminate());
  await waitFor(() => !src.link.connected, 2000);
  assert.ok(src.link.lostSince);

  // Reconnects on its own
  await waitFor(() => src.link.connected || fake.state.sockets.length > 1, 5000);
  assert.ok(fake.state.sockets.length > 1, 'reconnected to rosbridge');
  assert.equal(droneCalls(), callsBefore, 'link loss and reconnection sent nothing to the drone');
});
