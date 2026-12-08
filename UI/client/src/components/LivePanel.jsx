import { useState } from 'react';
import { MISSION_STEPS, MISSION_HELP, SENSOR_LABEL, SENSOR_COLOR } from '../lib/ersds.js';
import { AgeTag } from './ui.jsx';
import { fmtClock } from '../lib/format.js';

/** FR4: mission state as published by mission_manager (MissionState.msg). */
export function MissionProgress({ snap, ageOf, staleMs }) {
  const ms = snap.mission;
  const cur = ms?.stateName;
  const idx = MISSION_STEPS.indexOf(cur);
  const pctDone = ms?.totalWaypoints ? Math.min(1, ms.currentWaypoint / ms.totalWaypoints) : 0;
  return (
    <section className={`card ${ms && ageOf(ms) > staleMs ? 'is-stale' : ''}`}>
      <header>
        <span>Mission state</span>
        {ms && <AgeTag ageMs={ageOf(ms)} staleMs={staleMs} />}
      </header>
      {!ms ? (
        <p className="muted">{snap.source.kind === 'mavlink' ? 'mission_manager state is not visible over MAVLink.' : 'No MissionState received.'}</p>
      ) : (
        <>
          <ol className="stepper">
            {MISSION_STEPS.map((s, i) => (
              <li key={s} className={`${s === cur ? 'cur' : ''} ${i < idx ? 'done' : ''}`} title={MISSION_HELP[s]}>
                {s}
              </li>
            ))}
          </ol>
          <p className="mission-detail">{ms.detail || MISSION_HELP[cur]}</p>
          {ms.totalWaypoints > 0 && (
            <>
              <div className="gauge-bar">
                <div className="gauge-fill good" style={{ width: `${pctDone * 100}%` }} />
              </div>
              {!/^Waypoint/.test(ms.detail || '') && (
                <p className="muted small">
                  Waypoint {Math.min(ms.currentWaypoint + 1, ms.totalWaypoints)} of {ms.totalWaypoints}
                </p>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

/** FR6: targets from target_localizer (/perception/targets). */
export function TargetList({ targets, selectedId, onSelect, snapshotUrl }) {
  if (!targets.length) return <p className="muted">No targets yet.</p>;
  return (
    <ul className="targets">
      {targets.map((t) => (
        <li key={t.id} className={selectedId === t.id ? 'sel' : ''} onClick={() => onSelect(t)}>
          <span className="tdot" style={{ background: SENSOR_COLOR[t.sensors] }} />
          <div>
            <b>T{t.id}</b> {SENSOR_LABEL[t.sensors]} · {Math.round(t.confidence * 100)} %
            <span>
              {t.latitude.toFixed(6)}, {t.longitude.toFixed(6)} · ±{(t.position_uncertainty_m ?? 0).toFixed(1)} m · {t.hit_count} hits
            </span>
            {selectedId === t.id && snapshotUrl && t.snapshot_file && <img className="snap" src={snapshotUrl(t)} alt={`Snapshot of T${t.id}`} />}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function SafetyEvents({ events }) {
  if (!events.length) return <p className="muted">None.</p>;
  return (
    <ul className="safety">
      {[...events].reverse().map((e, i) => (
        <li key={i}>
          <b>{e.reasonName || e.reason_name}</b> → {e.actionName || e.action_name}
          <span>
            {e.t ? fmtClock(e.t) : `${e.elapsed_s} s`} · {e.detail}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function LivePanel({ snap, ageOf, info, request, selectedTarget, setSelectedTarget, follow, setFollow }) {
  const [msg, setMsg] = useState(null);
  const st = snap.vehicle.status;
  const ms = snap.mission?.stateName;
  const run = async (cmd, payload) => setMsg(await request(cmd, payload));
  const direct = info.directControl && snap.capabilities.direct;

  return (
    <>
      <MissionProgress snap={snap} ageOf={ageOf} staleMs={info.staleMs} />
      <label className="check">
        <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow the drone
      </label>

      <h3>
        Targets <span className="count">{snap.targets.list.length}</span>
        {snap.targets.t && <AgeTag ageMs={ageOf(snap.targets)} staleMs={Infinity} />}
      </h3>
      <TargetList targets={snap.targets.list} selectedId={selectedTarget?.id} onSelect={setSelectedTarget} />

      <h3>Safety events</h3>
      <SafetyEvents events={snap.safetyEvents.map((e) => ({ ...e, reasonName: REASON[e.reason], actionName: ACTION[e.action] }))} />

      {snap.capabilities.simControls && (
        <>
          <h3>{snap.source.kind === 'sitl' ? 'Demo: radio link' : 'Simulation'}</h3>
          <p className="muted small">
            {snap.source.kind === 'sitl'
              ? 'Cut the telemetry link: Mission Control drops every MAVLink packet. PX4 keeps flying on its own.'
              : 'Cut the telemetry link to test T4. The simulated drone keeps flying.'}
          </p>
          <div className="controls three">
            {[5, 15, 30].map((s) => (
              <button key={s} className="btn" onClick={() => run('sim_link_loss', { seconds: s })}>
                Cut {s} s
              </button>
            ))}
          </div>
        </>
      )}

      {direct && (
        <>
          <h3>Direct control (dev only)</h3>
          <div className="controls">
            <button className="btn" disabled={st?.armed} onClick={() => run('arm')}>Arm</button>
            <button className="btn" disabled={!st?.armed || !st?.landed} onClick={() => run('disarm')}>Disarm</button>
            <button className="btn" disabled={!st?.armed || !st?.landed} onClick={() => run('takeoff')}>Takeoff</button>
            {ms === 'SEARCH' || ms === 'TRANSIT' || ms === 'INVESTIGATE' ? (
              snap.mission.detail === 'Paused by operator' ? (
                <button className="btn" onClick={() => run('resume')}>Resume</button>
              ) : (
                <button className="btn" onClick={() => run('pause')}>Pause</button>
              )
            ) : (
              <button className="btn" disabled>Pause</button>
            )}
          </div>
        </>
      )}
      {msg && <p className={msg.ok ? 'good-text' : 'bad-text'}>{msg.message}</p>}
    </>
  );
}

const REASON = { 1: 'LOW_BATTERY', 2: 'TOO_FAR_FROM_HOME', 3: 'MISSION_TIMEOUT', 4: 'GPS_INVALID', 5: 'PERCEPTION_SILENT', 6: 'PX4_LINK_LOST' };
const ACTION = { 1: 'RETURN', 2: 'LAND' };
