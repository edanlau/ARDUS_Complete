import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { planSurvey, narrowestFootprint } from '../survey-planner.js';
import { gateCommand } from '../commands.js';
import { MapLogger } from '../map-logger.js';
import { readFlight, listFlights, targetsCsv, flightFilePath, coverageStats } from '../flight-store.js';
import { reportHtml } from '../report.js';
import { loadConfig } from '../config.js';
import { testErsds, tmpDir } from './helpers.js';

const ersds = testErsds();

test('ERSDS YAML files are read from drone_bringup/config', () => {
  assert.deepEqual(ersds.found.sort(), ['cameras.yaml', 'mission_sim.yaml', 'perception.yaml', 'safety.yaml']);
  assert.equal(ersds.safety.max_distance_from_home_m, 500);
  assert.equal(ersds.perception.confirm_hits, 3);
});

test('survey planner: spacing = narrower camera footprint x (1 - overlap)', () => {
  const fp = narrowestFootprint(ersds.cameras, 30);
  assert.equal(fp.name, 'thermal');
  assert.ok(Math.abs(fp.acrossM - 2 * 30 * Math.tan((28 * Math.PI) / 180)) < 1e-9);
  const area = [{ lat: 47.398, lon: 8.546 }, { lat: 47.398, lon: 8.5473 }, { lat: 47.3989, lon: 8.5473 }, { lat: 47.3989, lon: 8.546 }];
  const r = planSurvey({ area, altitudeM: 20, overlap: 0.2, cameras: ersds.cameras });
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.spacingM - 2 * 20 * Math.tan((28 * Math.PI) / 180) * 0.8) < 1e-9);
  assert.equal(r.waypoints.length % 2, 0);
  assert.ok(r.waypoints.length >= 10);
});

test('survey planner rejects bad input', () => {
  assert.equal(planSurvey({ area: [], altitudeM: 20, overlap: 0.2, cameras: ersds.cameras }).ok, false);
  assert.equal(planSurvey({ area: [{ lat: 1, lon: 1 }, { lat: 1, lon: 2 }, { lat: 2, lon: 2 }], altitudeM: 0, overlap: 0.2, cameras: ersds.cameras }).ok, false);
});

test('command policy: read-only + start by default, emergency on, direct control off', () => {
  const config = loadConfig({});
  const caps = { startMission: true, emergency: true, direct: true, simControls: true };
  assert.equal(gateCommand('start_mission', { config, caps, kind: 'sim' }), null);
  assert.equal(gateCommand('rtl', { config, caps, kind: 'sim' }), null);
  assert.equal(gateCommand('land', { config, caps, kind: 'sim' }), null);
  for (const c of ['arm', 'disarm', 'takeoff', 'pause', 'resume']) assert.match(gateCommand(c, { config, caps, kind: 'sim' }), /ENABLE_DIRECT_CONTROL/);
  assert.equal(gateCommand('upload_mission', { config, caps, kind: 'sim' }), null);
  assert.match(gateCommand('fly_to', { config, caps, kind: 'sim' }), /Unknown/);

  const noEmerg = loadConfig({ ENABLE_EMERGENCY_CMDS: 'false' });
  assert.match(gateCommand('rtl', { config: noEmerg, caps, kind: 'sim' }), /ENABLE_EMERGENCY_CMDS/);

  const direct = loadConfig({ ENABLE_DIRECT_CONTROL: 'true' });
  assert.equal(gateCommand('arm', { config: direct, caps, kind: 'sim' }), null);
  // MAVLink is read-only: direct control stays refused even when enabled
  const mav = { startMission: false, emergency: true, direct: false, simControls: false };
  assert.match(gateCommand('arm', { config: direct, caps: mav, kind: 'mavlink' }), /not available/);
  assert.match(gateCommand('start_mission', { config: direct, caps: mav, kind: 'mavlink' }), /not available/);
  assert.match(gateCommand('upload_mission', { config: direct, caps: mav, kind: 'mavlink' }), /not available/);
  assert.match(gateCommand('sim_link_loss', { config: direct, caps: mav, kind: 'mavlink' }), /Simulation only/);
});

test('config: source selection', () => {
  assert.equal(loadConfig({}).source, 'sim');
  assert.equal(loadConfig({ MAVLINK: 'serial:COM5:57600' }).source, 'mavlink');
  assert.equal(loadConfig({ SOURCE: 'rosbridge' }).source, 'rosbridge');
  // RTL/Land on by default only in the simulator; real sources need ENABLE_EMERGENCY_CMDS=true
  assert.equal(loadConfig({}).emergencyCmds, true);
  assert.equal(loadConfig({ SOURCE: 'mavlink' }).emergencyCmds, false);
  assert.equal(loadConfig({ SOURCE: 'rosbridge' }).emergencyCmds, false);
  assert.equal(loadConfig({ SOURCE: 'mavlink', ENABLE_EMERGENCY_CMDS: 'true' }).emergencyCmds, true);
  assert.throws(() => loadConfig({ SOURCE: 'px4' }));
});

test('flight file: write, list, read, CSV, report, safe paths', () => {
  const dir = tmpDir('ff');
  const log = new MapLogger({ flightsDir: dir, writtenBy: 'test' });
  const area = [{ lat: 47.398, lon: 8.546 }, { lat: 47.398, lon: 8.5465 }, { lat: 47.3985, lon: 8.5465 }, { lat: 47.3985, lon: 8.546 }];
  const id = log.begin({ home: { lat: 47.3977, lon: 8.5456, alt: 488 }, area, searchAltitudeM: 20 });
  assert.match(id, /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/);
  const fp = narrowestFootprint(ersds.cameras, 20);
  for (let i = 0; i <= 20; i++) {
    log.setClock(i);
    log.onPosition({ lat: 47.3982, lon: 8.546 + (0.0005 * i) / 20, altRel: 20, heading: 90 }, fp, true);
  }
  log.onMissionState({ state: 4, currentWaypoint: 1, totalWaypoints: 4, detail: 'x' });
  log.onSafetyEvent({ reason: 1, action: 1, detail: 'battery' });
  log.setTargets([{ id: 1, latitude: 47.3982, longitude: 8.5462, position_uncertainty_m: 1, confidence: 0.9, sensors: 3, hit_count: 5, first_seen: { sec: 1, nanosec: 0 }, last_seen: { sec: 2, nanosec: 0 }, snapshot_file: log.writeSnapshot('target_1.svg', '<svg/>') }]);
  log.finish();

  assert.equal(fs.existsSync(path.join(dir, id, 'map.json.tmp')), false, 'atomic write leaves no temp file');
  const doc = readFlight(dir, id);
  assert.equal(doc.complete, true);
  assert.equal(doc.safety_events[0].reason_name, 'LOW_BATTERY');
  assert.equal(doc.state_history[0].state_name, 'SEARCH');
  const cov = coverageStats(doc);
  assert.ok(cov.pct > 10 && cov.pct < 100, `partial coverage ${cov.pct}`);
  assert.equal(listFlights(dir)[0].targets, 1);
  assert.match(targetsCsv(doc), /^id,latitude,longitude/);
  assert.match(targetsCsv(doc), /visible\+thermal/);
  assert.match(reportHtml(doc), /ARDUS mission report/);
  assert.ok(flightFilePath(dir, id, 'snapshots/target_1.svg'));
  assert.equal(flightFilePath(dir, id, '../../etc/passwd'), null);
  assert.equal(readFlight(dir, '..'), null);
});
