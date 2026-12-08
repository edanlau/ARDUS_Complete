// Runtime configuration, read once from environment variables.
// See README.md ("Configuration") for the full list.

import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const bool = (v, fallback) => (v == null || v === '' ? fallback : /^(1|true|yes|on)$/i.test(String(v)));
const num = (v, fallback) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : fallback);

export const SOURCES = ['sim', 'sitl', 'mavlink', 'rosbridge'];

export function loadConfig(env = process.env) {
  // Backwards compatible: MAVLINK=... alone still selects the MAVLink source.
  const source = String(env.SOURCE || (env.MAVLINK ? 'mavlink' : 'sim')).toLowerCase();
  if (!SOURCES.includes(source)) throw new Error(`SOURCE must be one of ${SOURCES.join(', ')} (got "${source}")`);

  return {
    port: num(env.PORT, 4000),
    source,

    // Command policy. Default = read-only + "Start mission", as in the midterm report.
    directControl: bool(env.ENABLE_DIRECT_CONTROL, false), // Arm / Takeoff / Pause / Resume (simulator only)
    // RTL and Land. On by default only in the simulator: on a real source (radio, Pi)
    // they must be enabled on purpose, e.g. for PX4 SITL tests.
    emergencyCmds: bool(env.ENABLE_EMERGENCY_CMDS, source === 'sim'),

    // Simulator
    simSpeed: num(env.SIM_SPEED, 1),
    simMissionFile: env.SIM_MISSION_FILE || 'mission_sim.yaml',
    simSite: env.SIM_SITE || 'sitl', // see sim-sites.js

    // MAVLink (SiK telemetry radio, read-only)
    mavlink: env.MAVLINK || (source === 'sitl' ? 'udp:14550' : 'serial:COM5:57600'),

    // rosbridge on the Raspberry Pi
    rosbridgeUrl: env.ROSBRIDGE_URL || 'ws://localhost:9090',

    // Files
    flightsDir: path.resolve(env.ERSDS_FLIGHTS_DIR || path.join(os.homedir(), 'ersds_flights')),
    ersdsConfigDir: env.ERSDS_CONFIG_DIR || path.resolve(__dirname, '..', '..', 'drone_bringup', 'config'),
    tileCacheDir: env.TILE_CACHE_DIR || path.join(__dirname, 'data', 'tiles'),
    tileUrl: env.TILE_URL || 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    tilesOnline: bool(env.TILES_ONLINE, true),

    // Thresholds
    staleMs: num(env.STALE_MS, 2000), // NF3: data older than 2 s is greyed out
    linkTimeoutMs: num(env.LINK_TIMEOUT_MS, 3000), // no message for this long = link lost
    preflightMinBatteryPct: num(env.PREFLIGHT_MIN_BATTERY, 80),
    preflightMinSatellites: num(env.PREFLIGHT_MIN_SATS, 8),
  };
}
