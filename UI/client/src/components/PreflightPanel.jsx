import { useState } from 'react';
import { StatusDot } from './ui.jsx';
import { FIELD_CHECKS } from '../lib/preflight.js';

/** FR3: checklist with live values. Start stays locked until every required item passes. */
export function PreflightPanel({ pf, snap, fieldConfirmed, setFieldConfirmed, onStart, info }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const canStartHere = snap.capabilities.startMission;

  const start = async () => {
    setBusy(true);
    const r = await onStart();
    setResult(r);
    setBusy(false);
  };

  return (
    <>
      <h3>Pre-flight checklist</h3>
      <ul className="checklist">
        {pf.checks.map((c) => (
          <li key={c.id} className={c.status}>
            <StatusDot status={c.status} />
            <div>
              <span className="cl-label">
                {c.label}
                {!c.required && <em> (advisory)</em>}
              </span>
              <span className="cl-value">{c.value}</span>
            </div>
          </li>
        ))}
      </ul>

      <h3>Field checks</h3>
      <ul className="fieldchecks">
        {FIELD_CHECKS.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <label className="check big">
        <input type="checkbox" checked={fieldConfirmed} onChange={(e) => setFieldConfirmed(e.target.checked)} /> All field checks done
      </label>

      <h3>Start</h3>
      {canStartHere ? (
        <>
          <button className="btn primary big full" disabled={!pf.ready || busy} onClick={start}>
            {busy ? 'Sending…' : 'Start mission'}
          </button>
          {!pf.ready && <p className="muted">Locked: {pf.blocking.length} item{pf.blocking.length > 1 ? 's' : ''} not passing ({pf.blocking.map((b) => b.id).join(', ')}).</p>}
          {result && <p className={result.ok ? 'good-text' : 'bad-text'}>{result.message}</p>}
          <p className="muted small">After Start, mission_manager on the Pi flies the whole mission. The UI only watches; losing the UI does not affect the flight.</p>
        </>
      ) : (
        <p className="muted">
          Start mission is not available with the <b>{snap.source.kind}</b> source
          {snap.source.kind === 'mavlink' ? ': MAVLink is read-only. Start the mission from the Pi (rosbridge source) or with the team procedure.' : '.'}
        </p>
      )}
      {info.directControl && <p className="muted small">Direct control is ON (ENABLE_DIRECT_CONTROL=true): development only.</p>}
    </>
  );
}
