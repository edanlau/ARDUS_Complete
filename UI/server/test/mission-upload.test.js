// Checks mission_manager must do before leaving IDLE (reference for /autonomy/start_mission).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateMissionRequest, normalizeDrop } from '../mission-upload.js';
import { testErsds } from './helpers.js';

const safety = testErsds().safety;
const home = { lat: 47.397742, lon: 8.545594 };
const area = [{ lat: 47.398, lon: 8.546 }, { lat: 47.398, lon: 8.5473 }, { lat: 47.3989, lon: 8.5473 }, { lat: 47.3989, lon: 8.546 }];
const ok = { area, altitudeM: 20, overlap: 0.2, drop: null };
const ctx = { home, missionStateName: 'IDLE', armed: false, safety };

test('valid request is accepted', () => {
  const r = validateMissionRequest(ok, ctx);
  assert.equal(r.ok, true, r.message);
  assert.equal(validateMissionRequest(ok, { ...ctx, missionStateName: 'COMPLETE' }).ok, true);
});

test('each refusal has a clear reason', () => {
  const cases = [
    [{ ...ok, area: area.slice(0, 2) }, ctx, /at least 3 corners/],
    [{ ...ok, area: [...area.slice(0, 3), { lat: 'x', lon: 1 }] }, ctx, /invalid coordinate/],
    [{ ...ok, altitudeM: 2 }, ctx, /between 5 and 120/],
    [{ ...ok, altitudeM: 200 }, ctx, /between 5 and 120/],
    [{ ...ok, overlap: 0.95 }, ctx, /overlap/],
    [ok, { ...ctx, missionStateName: 'SEARCH' }, /busy \(SEARCH\)/],
    [ok, { ...ctx, armed: true }, /armed/],
    [ok, { ...ctx, home: null }, /Home position unknown/],
    [{ ...ok, area: [{ lat: 47.41, lon: 8.546 }, ...area.slice(1)] }, ctx, /max_distance_from_home_m = 500/],
    [{ ...ok, drop: { lat: 47.41, lon: 8.546 } }, ctx, /Drop point/],
  ];
  for (const [req, c, re] of cases) {
    const r = validateMissionRequest(req, c);
    assert.equal(r.ok, false, `should refuse: ${re}`);
    assert.match(r.message, re);
  }
});

test('drop modes', () => {
  assert.deepEqual(normalizeDrop(null), { mode: 'none' });
  assert.deepEqual(normalizeDrop({ lat: 1, lon: 2 }), { mode: 'point', lat: 1, lon: 2 });
  assert.deepEqual(normalizeDrop({ mode: 'point', lat: 1, lon: 2 }), { mode: 'point', lat: 1, lon: 2 });
  assert.deepEqual(normalizeDrop({ mode: 'first_target' }), { mode: 'first_target' });
});
