import { useState } from 'react';
import { num, fmtClock } from '../lib/format.js';
import { narrowestAcrossM, spacingFromOverlap, overlapFromSpacing } from '../lib/plan.js';

/** FR1 (search area, altitude, line spacing), FR2 (payload drop), and the Upload step (midterm Fig. 6–8). */
export function PlanPanel({ plan, setPlan, planResult, info, tool, setTool, running, upload, onUpload }) {
  const m = info.ersds.mission;
  const maxDist = info.ersds.safety.max_distance_from_home_m;
  const far = planResult?.maxCornerDistanceM;
  const estS = planResult?.ok ? planResult.lengthM / (m.cruise_speed_m_s || 5) : null;
  const update = (patch) => setPlan({ ...plan, ...patch });
  const across = narrowestAcrossM(info.ersds.cameras, plan.altitudeM);
  const spacing = spacingFromOverlap(across, plan.overlap);
  const dropMode = plan.drop?.mode || 'none';
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  // Spacing is typed as text: applying every keystroke would rewrite "1" (on the way to "17")
  // to the minimum before the next digit arrives.
  const [spacingText, setSpacingText] = useState(null);
  const minSpacing = across * 0.1; // overlap 90 %
  const onSpacing = (text) => {
    setSpacingText(text);
    const v = Number(String(text).replace(',', '.'));
    if (Number.isFinite(v) && v >= minSpacing && v <= across) update({ overlap: overlapFromSpacing(across, v) });
  };
  const resetSpacing = () => {
    setSpacingText(null);
    update({ overlap: m.track_overlap });
  };

  const doUpload = async () => {
    setBusy(true);
    setResult(await onUpload());
    setBusy(false);
  };

  return (
    <>
      <h3>1 · Search area</h3>
      <div className="seg">
        <button className={tool === 'area' ? 'on' : ''} onClick={() => setTool('area')}>Add corners</button>
        <button className={tool === 'drop' ? 'on' : ''} disabled={dropMode !== 'point'} onClick={() => setTool('drop')}>Move drop point</button>
      </div>
      <p className="muted">{tool === 'area' ? 'Click the map to add the corners of the area, in order.' : 'Click the map where the payload should be dropped.'}</p>
      <ol className="wplist">
        {plan.area.map((p, i) => (
          <li key={i}>
            <span>Corner {i + 1} · {p.lat.toFixed(5)}, {p.lon.toFixed(5)}</span>
            <button className="x" title="Remove" onClick={() => update({ area: plan.area.filter((_, j) => j !== i) })}>✕</button>
          </li>
        ))}
      </ol>
      <div className="controls">
        <button className="btn" disabled={!plan.area.length} onClick={() => update({ area: plan.area.slice(0, -1) })}>Undo corner</button>
        <button className="btn" disabled={!plan.area.length} onClick={() => update({ area: [] })}>Clear</button>
        {info.ersds.defaultArea.length > 0 && (
          <button className="btn wide" onClick={() => update({ area: info.ersds.defaultArea })}>Use default area ({info.ersds.defaultAreaLabel || info.ersds.missionFile})</button>
        )}
      </div>

      <h3>2 · Scan settings</h3>
      <div className="controls">
        <label className="field">
          Altitude (m)
          <input type="number" min="5" max="120" value={plan.altitudeM} onChange={(e) => update({ altitudeM: Number(e.target.value) })} />
        </label>
        <label className="field">
          Spacing (m)
          <input
            type="number"
            min={Number(minSpacing.toFixed(1))}
            max={Number(across.toFixed(1))}
            step="0.5"
            value={spacingText ?? Number(spacing.toFixed(1))}
            onChange={(e) => onSpacing(e.target.value)}
            onBlur={() => setSpacingText(null)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </label>
      </div>
      <p className="muted small">
        Spacing between {num(minSpacing)} and {num(across)} m: the thermal camera sees {num(across)} m wide at {plan.altitudeM} m → {Math.round(plan.overlap * 100)} % overlap between tracks.{' '}
        <a onClick={resetSpacing}>Reset ({Math.round(m.track_overlap * 100)} % overlap from {info.ersds.missionFile})</a>. The altitude must clear every obstacle: no obstacle avoidance.
      </p>

      <h3>3 · Payload drop</h3>
      <div className="seg three">
        {[
          ['none', 'None'],
          ['point', 'Chosen point'],
          ['first_target', 'First victim'],
        ].map(([mode, label]) => (
          <button
            key={mode}
            className={dropMode === mode ? 'on' : ''}
            onClick={() => {
              if (mode === 'point') {
                setTool('drop');
                update({ drop: plan.drop?.mode === 'point' ? plan.drop : { mode: 'point', lat: null, lon: null } });
              } else {
                setTool('area');
                update({ drop: mode === 'none' ? null : { mode } });
              }
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="muted small">
        {dropMode === 'none' && 'No payload on this mission.'}
        {dropMode === 'point' && (plan.drop?.lat != null ? `Drop at ${plan.drop.lat.toFixed(5)}, ${plan.drop.lon.toFixed(5)} after the search.` : 'Click the map to place the drop point.')}
        {dropMode === 'first_target' && 'Drop over the first person confirmed by both cameras, while the drone holds over it.'}{' '}
        No release hardware yet: simulated only.
      </p>

      <h3>Plan preview</h3>
      {plan.area.length < 3 ? (
        <p className="muted">Add at least 3 corners.</p>
      ) : !planResult ? (
        <p className="muted">Planning…</p>
      ) : !planResult.ok ? (
        <p className="bad-text">{planResult.message}</p>
      ) : (
        <div className="stats">
          <div className="stat"><span className="stat-label">Waypoints</span><span className="stat-value">{planResult.waypoints.length}</span></div>
          <div className="stat"><span className="stat-label">Area</span><span className="stat-value">{num((planResult.areaM2 || 0) / 10000, 2)}<small>ha</small></span></div>
          <div className="stat"><span className="stat-label">Search path</span><span className="stat-value">{Math.round(planResult.lengthM)}<small>m</small></span></div>
          <div className="stat"><span className="stat-label">Search time</span><span className="stat-value">{num(estS / 60)}<small>min</small></span></div>
          <div className={`stat wide ${far > maxDist ? 'alert' : ''}`}><span className="stat-label">Farthest corner from home (max {maxDist} m)</span><span className="stat-value">{far == null ? 'home unknown' : Math.round(far)}{far != null && <small>m</small>}</span></div>
        </div>
      )}

      <h3>4 · Upload</h3>
      <button className="btn primary big full" disabled={busy || running || plan.area.length < 3 || !planResult?.ok || (dropMode === 'point' && plan.drop?.lat == null)} onClick={doUpload}>
        {busy ? 'Uploading…' : 'Upload mission'}
      </button>
      {upload.matches ? (
        <p className="good-text">
          ✓ Uploaded at {fmtClock(upload.uploaded.at)}: {upload.uploaded.waypoints.length} waypoints ready. Next: Pre-flight.
        </p>
      ) : (
        upload.uploaded && <p className="warn-text">The plan changed since the last upload: upload it again.</p>
      )}
      {result && !result.ok && <p className="bad-text">{result.message}</p>}
      {running && <p className="muted">A mission is running: upload is locked until it ends.</p>}
      <p className="muted small">The drone side checks the plan (area, altitude, distance from home, mission state) and answers "waypoints ready".</p>
    </>
  );
}
