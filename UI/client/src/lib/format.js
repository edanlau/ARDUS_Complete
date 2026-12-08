// Formatting and data-age helpers.

export const num = (v, d = 1) => (v == null || Number.isNaN(Number(v)) ? '—' : Number(v).toFixed(d));
export const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)} %`);

export function fmtDuration(s) {
  if (s == null) return '—';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export const fmtClock = (t) => new Date(t).toLocaleTimeString('en-CA', { hour12: false });

/** "0.4 s ago", "12 s ago", "3 min ago", "never" */
export function fmtAge(ms) {
  if (ms == null) return 'never';
  if (ms < 1000) return `${(ms / 1000).toFixed(1)} s ago`;
  if (ms < 60000) return `${Math.round(ms / 1000)} s ago`;
  return `${Math.round(ms / 60000)} min ago`;
}

/**
 * Age of a data group in ms, robust to clock differences between the Pi and
 * the operator's device: (server time - group time) + time since the message
 * reached this browser.
 */
export function makeAgeOf(serverTime, receivedAt, now) {
  return (group) => (group?.t == null ? null : Math.max(0, serverTime - group.t) + Math.max(0, now - receivedAt));
}

export const fmtLatLon = (lat, lon) => (lat == null ? '—' : `${lat.toFixed(6)}, ${lon.toFixed(6)}`);
