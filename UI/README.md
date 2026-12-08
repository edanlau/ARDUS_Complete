# ARDUS Mission Control

Ground-station web UI for the ERSDS / ARDUS search-and-rescue drone (CEG 4912, group 11).
This follows the "Mission Control UI" section of the midterm report. A first responder:
1. plans a search mission;
2. checks that the drone is ready;
3. starts the mission and watches it;
4. reviews the map and the people found after landing.

**The UI does not fly the drone.** After "Start mission", `mission_manager` on the Pi flies
everything. The RC transmitter (safety pilot) and PX4 failsafes always take priority. Losing the
UI has no effect on the flight.

Requirement status: [REQUIREMENTS.md](REQUIREMENTS.md). Demo script: [DEMO.md](DEMO.md).
Flight files: [FLIGHT_FILE_FORMAT.md](FLIGHT_FILE_FORMAT.md).

## Status of the data sources

| Source | What it is | Status |
| --- | --- | --- |
| `sim` (default) | Simulated ERSDS stack: PX4, mission_manager, safety_monitor, target_localizer, map_logger | Works. Development and demos. |
| `sitl` | **The real PX4 autopilot in software** (PX4 SITL, SIH, Docker). An autonomy stand-in plays mission_manager's role over a companion MAVLink link | Works. Live demo: `npm run demo:sitl`. |
| `mavlink` | PX4 over MAVLink, **read-only** (SiK radio on the drone, or UDP) | Validated against PX4 SITL v1.18.0 (`npm run test:sitl`, 33/33). Not yet tested on the drone. |
| `rosbridge` | ROS 2 stack on the Raspberry Pi, through rosbridge | Tested against a fake rosbridge server only. Real drone integration: next semester. |

## Quick start (simulation)

Needs Node.js 20 or newer.

```bash
cd mission_control
npm install          # installs client/ and server/
npm run build        # builds the UI into client/dist
npm start            # http://localhost:4000, simulator
```

**Live demo with the real PX4 autopilot**: `npm run demo:sitl`. It needs Docker Desktop and the `px4io/px4-sitl:v1.18.0` image, and it works offline once the map tiles are cached. Script: [DEMO.md](DEMO.md).
Backup video of the demo: `npm run demo:video` → `demo-video/ARDUS_mission_control_demo.mp4`.
Built-in simulator only (no Docker): `npm run demo` (3x speed, own flight folder).
For UI development with hot reload: run `npm start`, then `npm run dev:client` and open http://localhost:5173.
Tests:
- `npm test`: server unit and integration tests (Node test runner).
- `npm run test:ui`: end-to-end tests in a real headless browser (Edge or Chrome, or set `BROWSER`). They click through the four tabs against the simulator, including link loss, server loss, RTL, review and every configuration. Run `npm run build` first. Screenshots go to `e2e/out/`.
  To watch it click through the UI in a visible browser window: PowerShell `$env:HEADED="1"; npm run test:ui`, Bash `HEADED=1 npm run test:ui`. It needs ports 4500 and 4611–4615 free, and stops with a message if one is taken.
- `npm run screenshots`: one clean simulated mission captured at 1920×1080 for slides (plan, pre-flight, live, link lost, review, report), saved to `screenshots/` (not committed).

The UI is served by the Node server, so the operator only needs a browser (NF1).
In the field the plan is to run the server on the Pi and join the Pi's Wi-Fi hotspot.

## Configuration

Environment variables. PowerShell: `$env:SOURCE="rosbridge"; npm start`. Bash: `SOURCE=rosbridge npm start`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `SOURCE` | `sim` | `sim`, `mavlink` or `rosbridge` |
| `ENABLE_DIRECT_CONTROL` | `false` | Shows Arm / Disarm / Takeoff / Pause / Resume. **Simulator only**, for development |
| `ENABLE_EMERGENCY_CMDS` | `true` in `sim`, `false` otherwise | RTL and Land buttons while the drone is armed. On a real source they must be enabled on purpose (e.g. PX4 SITL); keep them off on the real drone until it has been bench-tested |
| `ROSBRIDGE_URL` | `ws://localhost:9090` | rosbridge on the Pi, e.g. `ws://10.42.0.1:9090` |
| `MAVLINK` | `serial:COM5:57600` | `serial:<port>:<baud>` or `udp:<port>` |
| `ERSDS_FLIGHTS_DIR` | `~/ersds_flights` | Flight folders for the review screen |
| `ERSDS_CONFIG_DIR` | `../drone_bringup/config` | Where the ERSDS YAML files are read from |
| `SIM_SPEED` | `1` | Simulator time factor |
| `SIM_MISSION_FILE` | `mission_sim.yaml` | Mission YAML the simulator uses |
| `SIM_SITE` | `sitl` | Simulator home: `sitl` = PX4 SITL default home (Zurich), as in `mission_sim.yaml`, so the simulator matches a real SITL run. `uottawa` = optional demo site on campus (`server/sim-sites.js`); `mission_sim.yaml` is never modified |
| `TILES_ONLINE` | `true` | `false` = serve map tiles from the cache only |
| `STALE_MS` | `2000` | Data older than this is greyed out (NF3) |
| `LINK_TIMEOUT_MS` | `3000` | No data for this long = link lost |
| `PREFLIGHT_MIN_BATTERY` / `PREFLIGHT_MIN_SATS` | `80` / `8` | Pre-flight checklist thresholds |
| `PORT` | `4000` | HTTP port |

The server reads `mission*.yaml`, `safety.yaml`, `cameras.yaml` and `perception.yaml` from
`drone_bringup/config`. The UI therefore uses the same limits as the drone: max distance from
home, minimum battery, camera footprint, confirm hits… The startup log says which files it found.

## Command policy

From the midterm report. The server enforces it, not just the UI (`server/commands.js`).

| Command | When |
| --- | --- |
| Upload mission | Plan tab. The server validates the plan (area, altitude, distance from home, mission state, armed) and plans it. Answers "N waypoints ready" (midterm Fig. 6). `sim` and `rosbridge` only |
| Start mission | Pre-flight tab, locked until the checklist passes. Starts exactly the uploaded plan; a changed plan must be uploaded again. Each upload is used once |
| Return home (RTL), Land now | While armed, if `ENABLE_EMERGENCY_CMDS=true`. Two clicks (click, then confirm within 3 s). Disabled when there is no link |
| Arm, Disarm, Takeoff, Pause, Resume | Only with `ENABLE_DIRECT_CONTROL=true`, and only in the simulator |

Nothing is ever sent because of a link loss.

## Real drone integration

**Planned for next semester.** The December 2026 demo runs in simulation: the built-in simulator, and the real PX4 autopilot in software (PX4 SITL, see below).
The real-drone adapters are written: rosbridge to the Pi, and MAVLink over the SiK radio, read-only. The MAVLink one is validated against PX4 SITL. They are not yet tested on the drone.

## PX4 SITL in Docker (no Linux install)

`npm run demo:sitl` does all of this in one command. It starts a fresh PX4 SITL (sim speed ×3, simulated battery lasting 30 min) and runs Mission Control with `SOURCE=sitl`, with RTL/Land enabled (SITL only). Then it opens the browser. With `SOURCE=sitl`, an autonomy stand-in uploads the survey to PX4 over the companion MAVLink link (UDP 14540, the Pi's role, because mission_manager is a stub). PX4 then flies it, while the UI listens on the read-only telemetry link (UDP 14550). The Live tab's "Cut" buttons drop every telemetry packet for N seconds, while PX4 keeps flying.

By hand:

The official image runs PX4's SIH simulator on Windows (amd64 or arm64) through Docker Desktop. It sends MAVLink to the host on UDP 14550.

```powershell
docker run -dit --name px4sitl px4io/px4-sitl:v1.18.0      # no v1.17.0 image is published
$env:SOURCE="mavlink"; $env:MAVLINK="udp:14550"; $env:ENABLE_EMERGENCY_CMDS="true"; npm start   # SITL only
```

Arm and take off from the PX4 shell: `docker exec px4sitl /opt/px4/bin/px4-commander arm`, then `... takeoff`.
The recorded validation (T1) runs with `npm run test:sitl` and saves its video to `e2e/out/sitl/`.

## Offline maps (NF2)

Map tiles go through the server (`/tiles/z/x/y`) and are cached in `server/data/tiles`. Before going
to the field, open the UI while online and look at the search area at the zoom levels you need.
In the field, start with `TILES_ONLINE=false`. Without a tile, the map shows a grid, and every
position, track and target still works.
Do not bulk-download tiles: the imagery provider's terms forbid it.

## Screens

| Tab | Requirements | Content |
| --- | --- | --- |
| 1 · Plan | FR1, FR2 | Search area polygon, altitude, line spacing; payload drop (none / chosen point / first victim); live lawnmower preview and distance check; **Upload mission** |
| 2 · Pre-flight | FR3, NF5 | Live checklist (wireframe items: battery, PX4 health, position estimate, camera + FPGA, thermal camera, RC link, plus mission uploaded); field checks; Start mission (locked until everything passes) |
| 3 · Live | FR4, FR6, NF3 | Mission stepper, targets, safety events, telemetry with data age, simulated link cut (sim) |
| 4 · Review | FR5, FR6, FR7 | Saved flights, coverage map, targets with snapshots, report, CSV, map.json download |

Always visible: mission state and PX4 mode (header), link status (top right), red link-loss banner
with a counter (T4), and the RTL / Land bar while armed.

## Project layout

```
server/
  index.js             HTTP + WebSocket server, flight API, tiles
  commands.js          command policy
  config.js            environment variables
  ersds.js             names and constants from drone_interfaces, YAML loader
  source-base.js       shared: data age, link loss, live track
  sim-source.js        simulator
  rosbridge-source.js  Pi through rosbridge (not tested)
  mavlink-source.js    MAVLink telemetry, read-only (validated against PX4 SITL)
  sitl-source.js       PX4 SITL demo: telemetry + autonomy stand-in on the companion link
  sim-perception.js    simulated people / targets (sim and SITL)
  mission-upload.js    upload validation (reference for /autonomy/start_mission)
  sim-sites.js         optional simulator home sites
  survey-planner.js    lawnmower planner (same spec as survey_planner.py)
  map-logger.js        writes flight folders (reference for map_logger.py)
  flight-store.js      reads flight folders
  report.js            printable mission report
  tile-cache.js        offline map tiles
  test/                node --test
e2e/                   browser tests (test:ui), PX4 SITL validation (test:sitl), screenshots, demo video
scripts/demo-sitl.mjs  one-command live demo with PX4 SITL
client/src/
  App.jsx              layout, tabs, map wiring
  useDrone.js          WebSocket hook (telemetry, track deltas, commands, latency)
  components/          Header (banner, emergency bar), panels, MapView
  lib/                 pre-flight checks, formatting, constants
```

## WebSocket protocol (`/ws`)

Server → client:
- `{type:"hello", info, events}`
- `{type:"telemetry", serverTime, data, track:{flightId, from, points}}`, 5 Hz
- `{type:"event", event:{level, message, t}}`
- `{type:"ack", id, cmd, ok, message}`
- `{type:"plan_preview", id, result}`
- `{type:"pong", id, serverTime}`

Client → server: `{id, cmd, payload}`. `cmd` is one of:
- `upload_mission {area:[{lat,lon}], altitudeM, overlap, drop}`, where `drop` is `null`, `{mode:"point", lat, lon}` or `{mode:"first_target"}`. The ack carries `uploadId`.
- `start_mission {uploadId}`
- `rtl`, `land`
- `arm`, `disarm`, `takeoff`, `pause`, `resume`
- `sim_link_loss {seconds}`
- `plan_preview {area, altitudeM, overlap}`
- `resync`, `ping`

Every data group in `data` carries `t`, the server time it was received. The client shows its age
as `serverTime - t` plus the time since the message arrived, which works even if the Pi's clock is wrong.

REST:
- `GET /api/info`
- `GET /api/flights`
- `GET /api/flights/:id`
- `GET /api/flights/:id/report`
- `GET /api/flights/:id/targets.csv`
- `GET /api/flights/:id/map.json`
- `GET /api/flights/:id/files/<path>`
