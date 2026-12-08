import { fmtAge } from '../lib/format.js';

/** NF3: every live value shows its age; older than staleMs = greyed out. */
export function AgeTag({ ageMs, staleMs }) {
  const stale = ageMs == null || ageMs > staleMs;
  return <span className={`age ${stale ? 'stale' : ''}`}>{fmtAge(ageMs)}</span>;
}

export function Card({ title, ageMs, staleMs, children, note }) {
  const stale = ageMs !== undefined && (ageMs == null || ageMs > staleMs);
  return (
    <section className={`card ${stale ? 'is-stale' : ''}`}>
      <header>
        <span>{title}</span>
        {ageMs !== undefined && <AgeTag ageMs={ageMs} staleMs={staleMs} />}
      </header>
      {children}
      {note && <p className="card-note">{note}</p>}
    </section>
  );
}

export function Stat({ label, value, unit, tone }) {
  return (
    <div className={`stat ${tone || ''}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">
        {value}
        {unit && <small>{unit}</small>}
      </span>
    </div>
  );
}

export function Gauge({ value, low = 0.3, warn = 0.5 }) {
  if (value == null) return <div className="gauge-bar" />;
  const tone = value < low ? 'bad' : value < warn ? 'warn' : 'good';
  return (
    <div className="gauge-bar">
      <div className={`gauge-fill ${tone}`} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  );
}

export function StatusDot({ status }) {
  const sym = { pass: '✓', fail: '✕', unknown: '?', warn: '!' }[status];
  return <span className={`sdot ${status}`}>{sym}</span>;
}
