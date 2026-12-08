import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SimSource } from '../sim-source.js';
import { areaFromMission, MISSION_STATE_NAME } from '../ersds.js';
import { readFlight, listFlights, coverageStats } from '../flight-store.js';
import { testConfig, testErsds, waitFor } from './helpers.js';

function makeSim(overrides) {
  const logs = [];
  const config = testConfig({ linkTimeoutMs: 150, ...overrides });
  const ersds = testErsds();
  const sim = new SimSource({ config, ersds, log: (level, message) => logs.push({ level, message }) });
  return { sim, config, ersds, logs };
}

/** Drive the simulator by hand: dt seconds of simulated time per step. */
function run(sim, untilFn, { dt = 0.1, maxSteps = 20000 } = {}) {
  const states = [];
  for (let i = 0; i < maxSteps; i++) {
    sim.tick(dt, 0.1);
    const st = MISSION_STATE_NAME[sim.mm.state];
    if (states[states.length - 1] !== st) states.push(st);
    if (untilFn()) break;
  }
  return states;
}

test('sim: full mission follows the mission_manager states and writes a flight file', async (t) => {
  const { sim, config, ersds } = makeSim();
  t.after(() => sim.stop());
  sim.tick(0.1, 0.1);
  const area = areaFromMission(ersds.mission);
  assert.equal(area.length, 4, 'area from mission_sim.yaml');

  const res = await sim.command('start_mission', { area, altitudeM: 20, overlap: 0.2 });
  assert.equal(res.ok, true, res.message);
  const states = run(sim, () => sim.mm.state === 7);
  const main = states.filter((s) => s !== 'INVESTIGATE').filter((s, i, a) => s !== a[i - 1]);
  assert.deepEqual(main, ['PLAN', 'TAKEOFF', 'TRANSIT', 'SEARCH', 'RETURN', 'COMPLETE']);
  assert.ok(states.includes('INVESTIGATE'), 'investigated at least one target');
  assert.equal(sim.px4.armed, false);

  const flights = listFlights(config.flightsDir);
  assert.equal(flights.length, 1);
  const doc = readFlight(config.flightsDir, flights[0].id);
  assert.equal(doc.format, 'ersds.flight_map');
  assert.equal(doc.complete, true);
  assert.equal(doc.mission_state.state_name, 'COMPLETE');
  assert.ok(doc.track.length > 50);
  assert.ok(doc.targets.length >= 3, `found ${doc.targets.length} targets`);
  for (const tg of doc.targets) {
    for (const k of ['id', 'latitude', 'longitude', 'position_uncertainty_m', 'confidence', 'sensors', 'hit_count', 'first_seen', 'last_seen', 'snapshot_file']) assert.ok(k in tg, `Target.${k}`);
  }
  assert.ok(coverageStats(doc).pct > 90, 'lawnmower covers the area');
});

test('sim: payload dropped over the first confirmed victim (midterm Fig. 7)', async (t) => {
  const { sim, config, ersds } = makeSim();
  t.after(() => sim.stop());
  await sim.command('start_mission', { area: areaFromMission(ersds.mission), altitudeM: 20, overlap: 0.2, drop: { mode: 'first_target' } });
  run(sim, () => sim.mm.state === 7);
  assert.equal(sim.payload.released, true);
  assert.equal(sim.payload.targetId, 1);
  const doc = readFlight(config.flightsDir, listFlights(config.flightsDir)[0].id);
  assert.equal(doc.payload_drop.mode, 'first_target');
  assert.equal(doc.payload_drop.released, true);
  assert.equal(doc.payload_drop.target_id, 1);
});

test('sim: payload dropped at a chosen point before returning', async (t) => {
  const { sim, ersds } = makeSim();
  t.after(() => sim.stop());
  const drop = { mode: 'point', lat: 47.39845, lon: 8.5469 };
  await sim.command('start_mission', { area: areaFromMission(ersds.mission), altitudeM: 20, overlap: 0.2, drop });
  run(sim, () => sim.mm.state === 6);
  assert.equal(sim.payload.released, true);
  assert.equal(sim.payload.targetId, null);
  assert.match(sim.mm.detail, /payload dropped/);
});

test('sim: refuses an area beyond max_distance_from_home_m', async (t) => {
  const { sim } = makeSim();
  t.after(() => sim.stop());
  const far = [{ lat: 47.41, lon: 8.546 }, { lat: 47.41, lon: 8.547 }, { lat: 47.411, lon: 8.547 }];
  const res = await sim.command('start_mission', { area: far, altitudeM: 20, overlap: 0.2 });
  assert.equal(res.ok, false);
  assert.match(res.message, /max_distance_from_home_m/);
});

test('sim: low battery raises a SafetyEvent and returns home', async (t) => {
  const { sim, ersds } = makeSim();
  t.after(() => sim.stop());
  await sim.command('start_mission', { area: areaFromMission(ersds.mission), altitudeM: 20, overlap: 0.2 });
  run(sim, () => sim.mm.state === 4);
  sim.px4.remaining = 0.29;
  run(sim, () => sim.mm.state === 6, { maxSteps: 5 });
  assert.equal(MISSION_STATE_NAME[sim.mm.state], 'RETURN');
  assert.equal(sim.safetyEvents[0].reason, 1);
  assert.equal(sim.px4.navName, 'AUTO_RTL');
});

test('sim: emergency RTL makes PX4 leave Offboard and mission_manager go to RETURN', async (t) => {
  const { sim, ersds } = makeSim();
  t.after(() => sim.stop());
  await sim.command('start_mission', { area: areaFromMission(ersds.mission), altitudeM: 20, overlap: 0.2 });
  run(sim, () => sim.mm.state === 4);
  const r = await sim.command('rtl');
  assert.equal(r.ok, true);
  run(sim, () => sim.mm.state === 6, { maxSteps: 5 });
  assert.match(sim.mm.detail, /left Offboard \(AUTO_RTL\)/);
  run(sim, () => sim.mm.state === 7);
  assert.equal(MISSION_STATE_NAME[sim.mm.state], 'COMPLETE');
});

test('sim: link loss freezes what the UI sees but the mission keeps going (T4)', async (t) => {
  const { sim, ersds } = makeSim();
  t.after(() => sim.stop());
  await sim.command('start_mission', { area: areaFromMission(ersds.mission), altitudeM: 20, overlap: 0.2 });
  run(sim, () => sim.mm.state === 4);
  sim.tick(0.1, 0.1);
  const seenWp = sim.snapshot().mission.currentWaypoint;
  await sim.command('sim_link_loss', { seconds: 2 });
  const frozenT = sim.groups.position.t;
  run(sim, () => false, { maxSteps: 600 }); // 60 s of flight while the link is down
  sim.checkLink();
  await waitFor(() => (sim.checkLink(), !sim.link.connected), 1000);
  assert.equal(sim.groups.position.t, frozenT, 'no new data reached the UI');
  assert.ok(sim.mm.currentWaypoint > seenWp || sim.mm.state !== 4, 'the drone kept flying');
  await waitFor(() => (sim.tick(0.1, 0.1), sim.link.connected), 4000, 100);
  assert.ok(sim.snapshot().mission.currentWaypoint >= seenWp);
});
