import { TargetList, SafetyEvents } from './LivePanel.jsx';
import { fmtDuration, num } from '../lib/format.js';

/** FR5 (map stored on board), FR6 (detections), FR7 (download log, export report). Works with no drone link. */
export function ReviewPanel({ flights, flightsDir, doc, summary, openFlight, refresh, selectedTarget, setSelectedTarget, error }) {
  return (
    <>
      <h3>
        Saved flights <span className="count">{flights.length}</span>
        <button className="x right" title="Refresh" onClick={refresh}>⟳</button>
      </h3>
      <p className="muted small">Read from <code>{flightsDir}</code>: the flight folders map_logger writes on the Pi. Copy them from the SD card if the UI runs elsewhere.</p>
      <ul className="flights">
        {flights.length === 0 && <li className="muted">No flight folders yet.</li>}
        {flights.map((f) => (
          <li key={f.id} className={doc?.flight_dir === f.id ? 'sel' : ''} onClick={() => openFlight(f.id)}>
            <b>{f.id}</b>
            {f.error ? (
              <span className="bad-text">{f.error}</span>
            ) : (
              <span>
                {fmtDuration(f.elapsedS)} · {f.targets} targets · {f.coveragePct == null ? '—' : `${Math.round(f.coveragePct)} %`} covered
                {!f.complete && ' · incomplete'}
              </span>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="bad-text">{error}</p>}

      {doc && (
        <>
          <h3>Flight {doc.flight_dir}</h3>
          <div className="stats">
            <div className="stat"><span className="stat-label">Duration</span><span className="stat-value">{fmtDuration(doc.elapsed_s)}</span></div>
            <div className="stat"><span className="stat-label">Distance</span><span className="stat-value">{Math.round(summary?.distanceM || 0)}<small>m</small></span></div>
            <div className="stat"><span className="stat-label">Covered</span><span className="stat-value">{num(summary?.coveragePct, 0)}<small>%</small></span></div>
            <div className={`stat ${doc.targets.length ? 'alert' : ''}`}><span className="stat-label">Targets</span><span className="stat-value">{doc.targets.length}</span></div>
          </div>
          <p className="muted small">
            Final state {doc.mission_state?.state_name || '—'}{doc.complete ? '' : ' · file not marked complete'} · written by {doc.written_by}
          </p>
          <div className="controls">
            <a className="btn" href={`/api/flights/${doc.flight_dir}/report`} target="_blank" rel="noreferrer">Mission report</a>
            <a className="btn" href={`/api/flights/${doc.flight_dir}/targets.csv`}>Targets CSV</a>
            <a className="btn wide" href={`/api/flights/${doc.flight_dir}/map.json`}>Download flight file (map.json)</a>
          </div>

          <h3>Targets</h3>
          <TargetList
            targets={doc.targets}
            selectedId={selectedTarget?.id}
            onSelect={setSelectedTarget}
            snapshotUrl={(t) => `/api/flights/${doc.flight_dir}/files/${t.snapshot_file}`}
          />
          <h3>Safety events</h3>
          <SafetyEvents events={doc.safety_events || []} />
          <h3>Timeline</h3>
          <ul className="timeline">
            {(doc.state_history || []).map((s, i) => (
              <li key={i}>
                <b>{fmtDuration(s.elapsed_s)}</b> {s.state_name}
                {s.detail && <span> · {s.detail}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
