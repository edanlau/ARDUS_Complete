// FR7: printable mission report generated from a flight file. Self-contained HTML
// (inline SVG, no map tiles, no network) so it works offline and prints to PDF.

import { coverageStats, summarize, SENSOR_LABEL } from './flight-store.js';
import { toEnu } from './geo.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtDur = (s) => `${Math.floor((s || 0) / 60)} min ${Math.round((s || 0) % 60)} s`;

function mapSvg(doc) {
  const home = { lat: doc.home.latitude, lon: doc.home.longitude };
  const area = doc.search_area.latitudes.map((lat, i) => ({ lat, lon: doc.search_area.longitudes[i] }));
  const track = (doc.track || []).map((p) => ({ lat: p.latitude, lon: p.longitude }));
  const targets = doc.targets || [];
  const all = [home, ...area, ...track, ...targets.map((t) => ({ lat: t.latitude, lon: t.longitude }))].map((p) => toEnu(home, p));
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  const pad = 15;
  const minX = Math.min(...xs) - pad;
  const maxX = Math.max(...xs) + pad;
  const minY = Math.min(...ys) - pad;
  const maxY = Math.max(...ys) + pad;
  const W = 640;
  const scale = W / Math.max(maxX - minX, maxY - minY, 1);
  const H = Math.round((maxY - minY) * scale);
  const pt = (p) => {
    const e = toEnu(home, p);
    return [((e.x - minX) * scale).toFixed(1), ((maxY - e.y) * scale).toFixed(1)];
  };
  const poly = (pts) => pts.map((p) => pt(p).join(',')).join(' ');

  // Coverage cells
  let cells = '';
  const cov = doc.coverage;
  if (cov?.data) {
    const o = { lat: cov.origin.latitude, lon: cov.origin.longitude };
    const oe = toEnu(home, o);
    const s = cov.resolution_m * scale;
    for (let r = 0; r < cov.height; r++) {
      for (let c = 0; c < cov.width; c++) {
        if (cov.data[r * cov.width + c] < 50) continue;
        const x = (oe.x + c * cov.resolution_m - minX) * scale;
        const y = (maxY - (oe.y + (r + 1) * cov.resolution_m)) * scale;
        cells += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(s + 0.3).toFixed(1)}" height="${(s + 0.3).toFixed(1)}"/>`;
      }
    }
  }
  const [hx, hy] = pt(home);
  const tg = targets
    .map((t) => {
      const [x, y] = pt({ lat: t.latitude, lon: t.longitude });
      const r = Math.max(4, (t.position_uncertainty_m || 0) * scale);
      return `<circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" class="unc"/><circle cx="${x}" cy="${y}" r="4" class="tgt"/><text x="${+x + 7}" y="${+y - 6}">T${t.id}</text>`;
    })
    .join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="#f4f6f8"/>
  <g fill="#86efac" opacity="0.7">${cells}</g>
  <polygon points="${poly(area)}" fill="none" stroke="#b45309" stroke-width="2" stroke-dasharray="6 4"/>
  ${track.length > 1 ? `<polyline points="${poly(track)}" fill="none" stroke="#0369a1" stroke-width="2"/>` : ''}
  ${tg}
  <rect x="${hx - 6}" y="${hy - 6}" width="12" height="12" fill="#111"/><text x="${hx + 12}" y="${hy + 4}">Home</text>
  </svg>`;
}

function payloadLine(doc) {
  const p = doc.payload_drop;
  if (!p) return '<p>Payload: none planned.</p>';
  const plan = p.mode === 'first_target' ? 'over the first confirmed target' : 'at a chosen point';
  if (!p.released) return `<p>Payload: planned ${plan}, <b>not released</b>.</p>`;
  const where = `${p.latitude.toFixed(6)}, ${p.longitude.toFixed(6)}`;
  return `<p>Payload: released ${p.target_id != null ? `over target T${p.target_id}` : 'at the drop point'} (${where}) at ${fmtDur(p.released_elapsed_s)}.</p>`;
}

export function reportHtml(doc) {
  const s = summarize(doc);
  const cov = coverageStats(doc);
  const targets = doc.targets || [];
  const rows = targets
    .map((t) => `<tr><td>T${t.id}</td><td>${t.latitude.toFixed(6)}, ${t.longitude.toFixed(6)}</td><td>±${(t.position_uncertainty_m ?? 0).toFixed(1)} m</td><td>${Math.round((t.confidence ?? 0) * 100)} %</td><td>${SENSOR_LABEL[t.sensors] || t.sensors}</td><td>${t.hit_count}</td></tr>`)
    .join('');
  const events = (doc.safety_events || []).map((e) => `<li>${fmtDur(e.elapsed_s)} — <b>${esc(e.reason_name)}</b> → ${esc(e.action_name)}: ${esc(e.detail)}</li>`).join('');
  const states = (doc.state_history || []).map((e) => `<li>${fmtDur(e.elapsed_s)} — ${esc(e.state_name)}${e.detail ? `: ${esc(e.detail)}` : ''}</li>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ARDUS mission report ${esc(doc.flight_dir)}</title>
<style>
body{font:14px/1.45 system-ui,sans-serif;color:#111;max-width:900px;margin:24px auto;padding:0 16px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:24px 0 8px;border-bottom:1px solid #ccc}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:4px 8px;text-align:left}
.kv{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.kv div{border:1px solid #ddd;padding:8px;border-radius:6px}
.kv b{display:block;font-size:18px}svg text{font:11px sans-serif;fill:#111}.unc{fill:#f43f5e33;stroke:#f43f5e}.tgt{fill:#e11d48}
.note{color:#555;font-size:12px}@media print{button{display:none}}
</style></head><body>
<button onclick="print()">Print / save as PDF</button>
<h1>ARDUS mission report</h1>
<div class="note">Flight folder <code>${esc(doc.flight_dir)}</code> · written by ${esc(doc.written_by)} · started ${esc(doc.started_at)} (on-board clock, may be wrong without RTC battery)</div>
<h2>Summary</h2>
<div class="kv">
<div>Duration<b>${fmtDur(s.elapsedS)}</b></div>
<div>Distance flown<b>${Math.round(s.distanceM)} m</b></div>
<div>Area covered<b>${cov.pct == null ? 'n/a' : `${cov.pct.toFixed(0)} %`}</b></div>
<div>Targets<b>${targets.length}</b></div>
</div>
<p>Final mission state: <b>${esc(s.finalState || 'unknown')}</b>${doc.complete ? '' : ' (file not marked complete: flight interrupted or still running)'}. Search altitude ${esc(doc.search_altitude_m)} m.</p>
${payloadLine(doc)}
<h2>Map</h2>
${mapSvg(doc)}
<div class="note">Dashed: search area. Blue: flown track. Green: ground covered by the cameras. Red: targets with position uncertainty.</div>
<h2>Targets</h2>
${targets.length ? `<table><tr><th>ID</th><th>Position (WGS84)</th><th>Uncertainty</th><th>Confidence</th><th>Sensors</th><th>Hits</th></tr>${rows}</table>` : '<p>No targets found.</p>'}
<h2>Safety events</h2>
${events ? `<ul>${events}</ul>` : '<p>None.</p>'}
<h2>Mission timeline</h2>
<ul>${states}</ul>
<p class="note">Generated by ARDUS Mission Control. Positions are estimates from the on-board perception pipeline; confirm on the ground.</p>
</body></html>`;
}
