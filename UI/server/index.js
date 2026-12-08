// ARDUS Mission Control: backend.
//
// One data source feeds the UI, chosen with SOURCE:
//   sim        simulated ERSDS stack (default)
//   mavlink    PX4 over the SiK telemetry radio, read-only (+ RTL/Land)
//   rosbridge  the ROS 2 stack on the Raspberry Pi, through rosbridge
//
// Command policy: see commands.js. The server enforces it, not just the UI.

import express from 'express';
import { WebSocketServer } from 'ws';
import { createServer } from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadConfig } from './config.js';
import { loadErsdsConfig, areaFromMission, ROS } from './ersds.js';
import { planSurvey, maxCornerDistanceM } from './survey-planner.js';
import { listFlights, readFlight, flightFilePath, targetsCsv } from './flight-store.js';
import { reportHtml } from './report.js';
import { createTileCache } from './tile-cache.js';
import { gateCommand, SIM_ONLY } from './commands.js';
import { getSimSite } from './sim-sites.js';
import { validateMissionRequest, normalizeDrop } from './mission-upload.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const config = loadConfig();
const ersds = loadErsdsConfig(config.ersdsConfigDir, ['sim', 'sitl'].includes(config.source) ? config.simMissionFile : 'mission.yaml');
fs.mkdirSync(config.flightsDir, { recursive: true });

// Simulator site (SIM_SITE): home and, optionally, the default search area. In memory only.
const simSite = config.source === 'sim' ? getSimSite(config.simSite) : null;
if (simSite) {
  ersds.simHome = simSite.home;
  if (simSite.area) {
    ersds.mission = { ...ersds.mission, area_latitudes: simSite.area.map((p) => p.lat), area_longitudes: simSite.area.map((p) => p.lon) };
  }
}

// ---------------------------------------------------------------- events
const events = [];
function log(level, message) {
  const ev = { level, message, t: Date.now() };
  events.push(ev);
  if (events.length > 300) events.shift();
  broadcast({ type: 'event', event: ev });
  console.log(`[${level}] ${message}`);
}

// ---------------------------------------------------------------- source
async function createSource() {
  const opts = { config, ersds, log };
  if (config.source === 'mavlink') {
    const { MavlinkSource } = await import('./mavlink-source.js');
    return new MavlinkSource(opts);
  }
  if (config.source === 'sitl') {
    const { SitlSource } = await import('./sitl-source.js');
    return new SitlSource(opts);
  }
  if (config.source === 'rosbridge') {
    const { RosbridgeSource } = await import('./rosbridge-source.js');
    return new RosbridgeSource(opts);
  }
  const { SimSource } = await import('./sim-source.js');
  return new SimSource(opts);
}
const source = await createSource();

async function runCommand(cmd, payload) {
  const refused = gateCommand(cmd, { config, caps: source.capabilities, kind: source.kind });
  if (refused) return { ok: false, message: refused };
  if (!SIM_ONLY.has(cmd) && !source.link.connected) {
    return { ok: false, message: 'No link to the drone: command not sent. Use the RC transmitter.' };
  }
  try {
    if (cmd === 'upload_mission') return await uploadMission(payload || {});
    if (cmd === 'start_mission') {
      const u = source.uploaded;
      if (!u) return { ok: false, message: 'Upload the mission first (Plan tab)' };
      if (payload?.uploadId && payload.uploadId !== u.id) return { ok: false, message: 'The plan changed since the upload: upload it again' };
      const res = await source.command('start_mission', { area: u.area, altitudeM: u.altitudeM, overlap: u.overlap, drop: u.drop });
      if (res.ok) source.uploaded = null; // consumed: the next mission needs a new upload
      return res;
    }
    return await source.command(cmd, payload || {});
  } catch (e) {
    return { ok: false, message: `${cmd} failed: ${e.message}` };
  }
}

/** Midterm Fig. 6: "upload mission" -> validation + planning -> "ack: waypoints ready". */
async function uploadMission(payload) {
  const req = {
    area: payload.area,
    altitudeM: Number(payload.altitudeM),
    overlap: Number(payload.overlap),
    drop: normalizeDrop(payload.drop),
  };
  const v = validateMissionRequest(req, {
    home: source.groups.home || null,
    missionStateName: source.groups.mission?.stateName ?? null,
    armed: source.groups.status?.armed ?? null,
    safety: ersds.safety,
  });
  if (!v.ok) return { ok: false, message: `Upload refused: ${v.message}` };
  const plan = await planPreview(req);
  if (!plan.ok) return { ok: false, message: `Upload refused: ${plan.message}` };
  const id = `u${Date.now()}`;
  source.uploaded = {
    id,
    at: Date.now(),
    ...req,
    waypoints: plan.waypoints,
    spacingM: plan.spacingM ?? null,
    lengthM: plan.lengthM ?? null,
    planner: plan.planner || 'local',
    maxCornerDistanceM: plan.maxCornerDistanceM,
  };
  const by = plan.planner === 'pi' ? 'survey_planner on the Pi' : 'local planner';
  return { ok: true, uploadId: id, message: `Mission uploaded: ${plan.waypoints.length} waypoints ready (${by})` };
}

async function planPreview({ area, altitudeM, overlap }) {
  const alt = Number(altitudeM) || ersds.mission.search_altitude_m;
  const ov = Number.isFinite(Number(overlap)) ? Number(overlap) : ersds.mission.track_overlap;
  const remote = await source.planSurvey?.({ area, altitudeM: alt, overlap: ov }).catch(() => null);
  const res = remote || { ...planSurvey({ area, altitudeM: alt, overlap: ov, cameras: ersds.cameras }), planner: 'local' };
  const home = source.groups.home || null;
  return { ...res, maxCornerDistanceM: home && area?.length ? maxCornerDistanceM(home, area) : null };
}

// ---------------------------------------------------------------- HTTP
const app = express();
app.use(express.json({ limit: '1mb' }));
const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const tiles = createTileCache({ dir: config.tileCacheDir, url: config.tileUrl, online: config.tilesOnline });

function info() {
  return {
    source: config.source,
    directControl: config.directControl,
    emergencyCmds: config.emergencyCmds,
    staleMs: config.staleMs,
    linkTimeoutMs: config.linkTimeoutMs,
    preflight: { minBatteryPct: config.preflightMinBatteryPct, minSatellites: config.preflightMinSatellites },
    ersds: {
      configDir: ersds.dir,
      filesFound: ersds.found,
      missionFile: ersds.missionFile,
      mission: ersds.mission,
      safety: ersds.safety,
      perception: ersds.perception,
      cameras: ersds.cameras,
      defaultArea: areaFromMission(ersds.mission),
      defaultAreaLabel: simSite?.area ? simSite.label : ersds.missionFile,
    },
    flightsDir: config.flightsDir,
    tiles: { online: config.tilesOnline, cached: tiles.count() },
    rosTopics: ROS,
  };
}

app.get('/api/info', (_req, res) => res.json(info()));
app.get('/tiles/:z/:x/:y', tiles.handler);

app.get('/api/flights', (_req, res) => res.json(listFlights(config.flightsDir)));
app.get('/api/flights/:id', (req, res) => {
  try {
    const doc = readFlight(config.flightsDir, req.params.id);
    return doc ? res.json(doc) : res.status(404).json({ error: 'Flight not found' });
  } catch (e) {
    return res.status(422).json({ error: e.message });
  }
});
app.get('/api/flights/:id/targets.csv', (req, res) => {
  const doc = readFlight(config.flightsDir, req.params.id);
  if (!doc) return res.status(404).end();
  res.set({ 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="${doc.flight_dir}_targets.csv"` }).send(targetsCsv(doc));
});
app.get('/api/flights/:id/report', (req, res) => {
  const doc = readFlight(config.flightsDir, req.params.id);
  if (!doc) return res.status(404).end();
  res.type('html').send(reportHtml(doc));
});
app.get('/api/flights/:id/map.json', (req, res) => {
  const file = flightFilePath(config.flightsDir, req.params.id, 'map.json');
  if (!file) return res.status(404).end();
  res.download(file, `${req.params.id}_map.json`, { dotfiles: 'allow' }); // path already validated by flightFilePath
});
app.get(/^\/api\/flights\/([\w.-]+)\/files\/(.+)$/, (req, res) => {
  const file = flightFilePath(config.flightsDir, req.params[0], req.params[1]);
  return file ? res.sendFile(file, { dotfiles: 'allow' }) : res.status(404).end(); // validated: stays inside the flight folder
});

// Serve the built UI (npm run build in client/)
const dist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|ws|tiles).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// ---------------------------------------------------------------- WebSocket
function broadcast(msg) {
  const data = JSON.stringify(msg);
  for (const c of wss.clients) if (c.readyState === 1) c.send(data);
}

// Telemetry at 5 Hz. The flown track is sent as deltas: clients get the whole
// track on connect, then only new points.
let sentTrack = { flightId: null, length: 0 };
function telemetryMessage(full) {
  const snap = source.snapshot();
  const flightId = source.flight?.id || null;
  let track;
  if (full || flightId !== sentTrack.flightId || source.track.length < sentTrack.length) {
    track = { flightId, from: 0, points: source.track };
  } else {
    track = { flightId, from: sentTrack.length, points: source.track.slice(sentTrack.length) };
  }
  return { type: 'telemetry', serverTime: Date.now(), data: snap, track };
}

setInterval(() => {
  const msg = telemetryMessage(false);
  sentTrack = { flightId: msg.track.flightId, length: source.track.length };
  broadcast(msg);
}, 200);

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'hello', info: info(), events: events.slice(-100) }));
  ws.send(JSON.stringify(telemetryMessage(true)));
  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return ws.send(JSON.stringify({ type: 'ack', ok: false, message: 'Invalid message' }));
    }
    const { id, cmd, payload } = msg;
    if (cmd === 'resync') return ws.send(JSON.stringify(telemetryMessage(true)));
    if (cmd === 'ping') return ws.send(JSON.stringify({ type: 'pong', id, serverTime: Date.now() })); // T2 latency
    if (cmd === 'plan_preview') {
      const result = await planPreview(payload || {});
      return ws.send(JSON.stringify({ type: 'plan_preview', id, result }));
    }
    const result = await runCommand(cmd, payload);
    log(result.ok ? 'info' : 'error', result.message);
    ws.send(JSON.stringify({ type: 'ack', id, cmd, ...result }));
  });
});

source.start();
server.listen(config.port, () => {
  console.log(`ARDUS Mission Control on http://localhost:${config.port}`);
  console.log(`  source: ${source.label}${source.untested ? ' (NOT VALIDATED)' : ''}`);
  console.log(`  direct control: ${config.directControl ? 'ON' : 'off'}, emergency RTL/Land: ${config.emergencyCmds ? 'on' : 'OFF'}`);
  if (simSite) console.log(`  simulator site: ${config.simSite} (${simSite.label})`);
  console.log(`  ERSDS config: ${ersds.found.length ? ersds.found.join(', ') : 'NOT FOUND, using defaults'} (${ersds.dir})`);
  console.log(`  flights: ${config.flightsDir}`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    source.stop();
    process.exit(0);
  });
}
