import { useState, useEffect } from 'react';
import { MISSION_TONE } from '../lib/ersds.js';
import { fmtDuration } from '../lib/format.js';

/** Mission state on the left, link status on the right (midterm report, Figure 8). */
const PHASE_TONE = { IDLE: 'grey', PLANNING: 'blue', UPLOADED: 'blue', READY: 'green', REVIEW: 'grey' };
const PHASE_HELP = {
  IDLE: 'No plan yet',
  PLANNING: 'Plan drawn, not uploaded',
  UPLOADED: 'Uploaded: waypoints ready, checklist not passed yet',
  READY: 'Uploaded and every pre-flight check passes: ready to start',
  REVIEW: 'Flight finished: review the map stored on board',
};

export function Header({ snap, wsUp, now, phase }) {
  const ms = snap.mission;
  const st = snap.vehicle.status;
  const src = snap.source;
  const linkOk = wsUp && src.connected;
  const flightS = snap.flight && st?.armed ? (now - snap.flight.startedAt) / 1000 : null;
  let linkText;
  if (!wsUp) linkText = 'Server unreachable';
  else if (src.connected) linkText = `${src.label} · connected`;
  else if (src.everConnected) linkText = `${src.label} · LINK LOST`;
  else linkText = `${src.label} · waiting for data…`;

  return (
    <header className="topbar">
      <div className="brand">
        <span className="logo">ARDUS</span>
        <span className="brand-sub">Mission Control</span>
      </div>
      <div className="topbar-mid">
        <span className="topbar-label">Mission</span>
        <span className={`badge big ${MISSION_TONE[ms?.stateName] || 'grey'}`} title="State published by mission_manager on the Pi">{ms?.stateName || 'UNKNOWN'}</span>
        {phase && (
          <>
            <span className="topbar-label">Ground</span>
            <span className={`badge ${PHASE_TONE[phase]}`} title={PHASE_HELP[phase]}>{phase}</span>
          </>
        )}
        {ms?.totalWaypoints > 0 && (
          <span className="topbar-item">
            WP <b>{Math.min(ms.currentWaypoint + 1, ms.totalWaypoints)}/{ms.totalWaypoints}</b>
          </span>
        )}
        <span className="topbar-label">PX4</span>
        <span className="badge grey">{st?.navStateName || '—'}</span>
        <span className={`badge ${st?.armed ? 'red' : 'grey'}`}>{st ? (st.armed ? 'ARMED' : 'DISARMED') : '—'}</span>
        {flightS != null && (
          <span className="topbar-item">
            Flight <b>{fmtDuration(flightS)}</b>
          </span>
        )}
      </div>
      {src.untested && <span className="badge amber" title="This adapter has not been validated against real hardware">NOT VALIDATED</span>}
      <div className={`conn ${linkOk ? 'ok' : 'down'}`}>
        <span className="dot" /> {linkText}
      </div>
    </header>
  );
}

/** T4: red banner with a counter while the link is down. Never sends anything to the drone. */
export function LinkBanner({ snap, wsUp, wsDownSince, now }) {
  if (!wsUp) {
    const s = wsDownSince ? Math.round((now - wsDownSince) / 1000) : 0;
    return (
      <div className="banner red">
        <b>Mission Control server unreachable for {s} s.</b> Reconnecting automatically. The drone is not affected: it keeps flying its mission. Showing last known data.
      </div>
    );
  }
  const src = snap.source;
  if (!src.connected && src.everConnected) {
    const s = src.lostSince ? Math.round((now - src.lostSince) / 1000) : 0;
    return (
      <div className="banner red">
        <b>Link to the drone lost for {s} s.</b> Reconnecting automatically. The drone continues its mission on its own; the safety pilot (RC) and PX4 failsafes stay in charge. Map shows the last known position.
      </div>
    );
  }
  return null;
}

/**
 * RTL and Land: always reachable while the drone is armed, from every tab.
 * Two clicks (arm the button, then confirm within 3 s) so a stray click cannot trigger them.
 */
export function EmergencyBar({ snap, info, request, wsUp }) {
  const st = snap.vehicle.status;
  const [armedBtn, setArmedBtn] = useState(null);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!armedBtn) return undefined;
    const id = setTimeout(() => setArmedBtn(null), 3000);
    return () => clearTimeout(id);
  }, [armedBtn]);

  if (!st?.armed) return null;
  if (!info.emergencyCmds || !snap.capabilities.emergency) {
    return <div className="banner amber">Drone armed. Emergency commands are disabled in this mode: use the RC transmitter to take over.</div>;
  }
  const canSend = wsUp && snap.source.connected;
  const click = async (cmd) => {
    if (armedBtn !== cmd) return setArmedBtn(cmd);
    setArmedBtn(null);
    const r = await request(cmd);
    setResult(r);
  };
  return (
    <div className="emergency">
      <span className="emergency-label">Emergency</span>
      <button className="btn danger big" disabled={!canSend} onClick={() => click('rtl')}>
        {armedBtn === 'rtl' ? 'Click again: RETURN HOME' : 'Return home (RTL)'}
      </button>
      <button className="btn warn big" disabled={!canSend} onClick={() => click('land')}>
        {armedBtn === 'land' ? 'Click again: LAND HERE' : 'Land now'}
      </button>
      {!canSend && <span className="emergency-note">No link: commands cannot be sent. Use the RC transmitter.</span>}
      {canSend && result && <span className={`emergency-note ${result.ok ? '' : 'bad'}`}>{result.message}</span>}
    </div>
  );
}
