# Mission Control UI: requirements traceability

Source: midterm report, "Mission Control UI: Requirements" (FR1–FR7, NF1–NF6) and
"Mission Control UI: Test Procedures" (T1–T8). Last updated 2026-11-28, branch `azzam/mission-control-ui`.

Each requirement has two statuses:
- **UI (simulation)**: what works today with `SOURCE=sim`.
- **Real drone**: what works with the Pi or the Pixhawk.

Values are **done**, **partial**, **waiting on Pi** or **not started**.

"Waiting on Pi" means the UI side is written but needs the ERSDS ROS nodes, which are still stubs
in the repo, or a proposed interface (see README, "Proposed interfaces").

## Validation levels

Real drone integration is **planned for next semester**. The December 2026 demo runs in simulation.

| Level | What was run | Result |
| --- | --- | --- |
| Built-in simulator | Every screen and requirement, in a real browser | **done**: 106 browser checks + 19 server tests |
| **PX4 SITL v1.18.0** (the real PX4 flight software, SIH, Docker) | MAVLink telemetry adapter vs PX4's own state (T1) | **done**: 33/33 (`npm run test:sitl`, video `e2e/out/sitl/`) |
| PX4 SITL v1.18.0 | Full mission flown by PX4 from the UI: plan, upload, PX4 flies the survey, live link loss, RTL from the UI, landing, review (`SOURCE=sitl`) | **done**: `npm run demo:sitl` (live), `npm run demo:video` (recorded). mission_manager and perception are stand-ins (the ROS nodes are stubs) |
| ERSDS ROS 2 stack on the Pi (rosbridge) | | next semester |
| Real drone (Pixhawk 6C, SiK radio, Pi) | | next semester |

No v1.17.0 PX4 SITL image is published (the drone runs v1.17.0). The MAVLink messages and modes used by the UI are the same in 1.17 and 1.18.


Automated tests, all passing on 2026-11-29:
- `npm test`: 19 server tests.
- `npm run test:ui`: 106 checks in a real headless browser. They cover every tab, upload, link loss, server loss, RTL, payload drop, review and downloads, plus the configurations: direct control, emergency off, MAVLink with no radio, rosbridge with no Pi.

## Functional requirements

| Req | Requirement (midterm) | UI (simulation) | Real drone | Where in the code | How to test |
| --- | --- | --- | --- | --- | --- |
| FR1 | Draw a search area as a polygon on a map and set scan altitude and line spacing | **done**: polygon by clicking; Altitude and Spacing (m) fields as in the wireframe (spacing ↔ overlap through the thermal camera footprint); live lawnmower preview | **partial**: preview uses the Pi's `/autonomy/plan_survey` when reachable; Start needs the proposed `/autonomy/start_mission` | `client/src/components/PlanPanel.jsx`, `client/src/lib/plan.js`, `server/survey-planner.js` | Plan tab: click corners; altitude 20 → 30 m widens the spacing; spacing 17 → 10 m adds tracks. A corner > 500 m from home turns red and its upload is refused. UI test `plan`, `plan-limit` |
| FR2 | Configure the payload: drop at a chosen point | **done in sim**: None / Chosen point / First victim (wireframe "first victim"); sim drops over the first confirmed target or at the point after the search; release logged and saved in the flight file and report | **not started**: no payload hardware, and no drop in `MissionState.msg` | `PlanPanel.jsx`, `server/sim-source.js` (`releasePayload`), `server/map-logger.js` (`payload_drop`) | Plan → Payload drop → First victim; in Live the log says "Payload released over target T1" and the ⬇ marker appears. Tests `sim: payload dropped …` |
| FR3 | Pre-flight checklist with live values: battery, PX4 health, sensors, FPGA, camera status | **done**: wireframe items (battery, PX4 health, position estimate, camera + FPGA, thermal camera, RC link) plus link, disarmed, compute battery, mission_manager ready, mission uploaded, and the field-checks confirmation; Start locked until they pass | **partial**: PX4 items work through rosbridge or MAVLink; RC link known over MAVLink only; thermal/FPGA heartbeats need the Pi nodes; compute battery needs a proposed topic | `client/src/lib/preflight.js`, `components/PreflightPanel.jsx` | Pre-flight tab: one red item (field checks) until ticked → READY. UI test `preflight` |
| FR4 | Show mission state (Takeoff, Transit, Scan, Return, Land) | **done**: the 8 `MissionState.msg` states, current waypoint, detail text | **waiting on Pi**: `/autonomy/mission_state` (mission_manager is a stub) | `components/LivePanel.jsx` (`MissionProgress`), `components/Header.jsx`, `server/sim-source.js` | Live tab during a simulated mission: the stepper goes IDLE → PLAN → TAKEOFF → TRANSIT → SEARCH → INVESTIGATE → RETURN → COMPLETE. Test `sim: full mission follows …` |
| FR5 | Download and display the stitched 2D map after landing | **partial**: track, coverage grid and targets from the on-board flight file; no stitched image | **waiting on Pi**: `map_logger` must write the proposed format; stitched image not in the repo's plan | `server/flight-store.js`, `components/ReviewPanel.jsx`, `MapView.jsx` (`CoverageOverlay`), [FLIGHT_FILE_FORMAT.md](FLIGHT_FILE_FORMAT.md) | Review tab after a simulated flight: green = covered, amber = missed, % covered. Test `flight file: write, list, read …` |
| FR6 | Show thermal detections | **done**: targets with sensor (thermal / visible / both), confidence, uncertainty circle, hits, snapshot | **waiting on Pi**: `/perception/targets` (target_localizer is a stub) | `components/LivePanel.jsx` (`TargetList`), `MapView.jsx`, `server/sim-source.js` (`targetMsg`) | Live tab: targets appear during SEARCH; click one on the map or in the list. Review: snapshot shown |
| FR7 | Download the flight log and export a mission report | **done**: `map.json` download, printable HTML report (works offline), targets CSV | **partial**: same once map_logger writes the file; the PX4 `.ulg` log is still downloaded with QGroundControl | `server/report.js`, `server/index.js` (`/api/flights/:id/…`), `ReviewPanel.jsx` | Review tab: "Mission report" → Print / save as PDF; "Targets CSV"; "Download flight file" |

The midterm report says "eight functional requirements" but its table lists seven (FR1–FR7).
FR4 names the phases "Takeoff, Transit, Scan, Return, Land". The repo's `MissionState.msg` uses
IDLE, PLAN, TAKEOFF, TRANSIT, SEARCH, INVESTIGATE, RETURN and COMPLETE, and the UI follows the repo.

## Non-functional requirements

| Req | Requirement (midterm) | UI (simulation) | Real drone | Where in the code | How to test |
| --- | --- | --- | --- | --- | --- |
| NF1 | Runs in a browser on a laptop or tablet; nothing to install on the operator device | **done** | **partial**: server not yet installed on the Pi | `server/index.js` serves `client/dist` | Open `http://<server>:4000` from another device on the same network |
| NF2 | Works with no Internet: map tiles and app files cached or served by the Pi | **done**: app served locally; tiles cached on the server; grid background when a tile is missing | **partial**: to repeat on the Pi hotspot (T6) | `server/tile-cache.js`, `TILES_ONLINE=false` | View the area online once, restart with `TILES_ONLINE=false`, disconnect Wi-Fi: map and all screens load. Checked on 2026-11-28: cached tile 200, missing tile 404, app 200 |
| NF3 | Every live value shows its age; older than 2 s is greyed out as stale | **done** | **done in code**: the same mechanism for every source (`source-base.js`) | `server/source-base.js` (per-group timestamps), `client/src/lib/format.js` (`makeAgeOf`), `components/ui.jsx` (`Card`, `AgeTag`) | Every card shows "x s ago"; cut the link (Live → Simulation → Cut 15 s): cards grey out after 2 s |
| NF4 | The UI is never the only way to stop the drone: RC and PX4 failsafes take priority | **done**: no command on link loss; RTL/Land disabled without a link, with the message "use the RC transmitter"; banner text says so | **done in code**; failsafe parameters on the Pixhawk must be checked by the team (see note below) | `server/index.js` (`runCommand`), `components/Header.jsx` | Cut the link while armed: emergency buttons disable and point to the RC |
| NF5 | Readable outdoors: high contrast, large touch targets, at most 3 taps to start a mission | **partial**: dark high-contrast theme, large emergency/start buttons; Start = Pre-flight tab → field-checks box → Start (3 taps once the plan is set) | **partial**: outdoor readability and tablet size not tested | `client/src/App.css` | Count taps from the Live tab with a saved plan; try on a tablet in daylight |
| NF6 | Losing the UI connection has no effect on the autonomous mission | **done**: the simulated mission keeps flying through a cut; the UI sends nothing | **done in code** (rosbridge/MAVLink adapters send nothing on link loss); to confirm in SITL (T4) | `server/sim-source.js` (`sim_link_loss`), `source-base.js` (`markDown`) | Tests `sim: link loss freezes …`, `rosbridge source: … link loss … sent nothing`, `mavlink source: … still nothing sent` |

## Test procedures

| Test | Procedure (midterm) | Pass criterion | Status | How it was run / what is left |
| --- | --- | --- | --- | --- |
| T1 Telemetry display | In SITL, arm and change modes from QGroundControl | UI shows the same armed state and mode as QGC | **done in SITL (MAVLink source)**, 2026-11-29, PX4 SITL v1.18.0 (SIH, Docker `px4io/px4-sitl`). No v1.17.0 image exists; MAVLink fields used are unchanged between 1.17 and 1.18. rosbridge source: waiting on step 3 | `npm run test:sitl`: PX4's own state (`px4-commander status`, `px4-listener`) used as ground truth instead of QGC (no QGC for this ARM64 laptop yet). 33/33: armed, mode, position (< 1 m), battery, GPS, data age, arm and takeoff from the PX4 shell, RTL and Land from the UI accepted by PX4, link loss (SITL paused), reconnection after a PX4 restart. Video: `e2e/out/sitl/sitl_mavlink_T1.mp4` |
| T2 Telemetry latency | Timestamp on the Pi and in the browser | Median delay < 500 ms on the Pi hotspot | **partial**: UI shows the median round trip to the server ("UI↔server … ms RTT") and each value's age | To measure on the Pi hotspot. Local: a few ms |
| T3 Stale data | Stop rosbridge while the UI is open | Values grey out and a "link lost" banner appears within the stale threshold | **done in sim** / **waiting on Pi** | Sim: Cut 15 s → banner after 3 s (`LINK_TIMEOUT_MS`), cards grey after 2 s. rosbridge: socket close → link lost immediately (test) |
| T4 Link loss in mission | In SITL, start a mission, then disconnect the browser | Mission continues and completes; PX4 log shows no mode change | **done in SITL**, 2026-11-29 | PX4 SITL v1.18.0 flying the uploaded survey; telemetry link cut for 15 s (every MAVLink packet dropped): red banner, values greyed, nothing sent; PX4 kept flying in AUTO_MISSION, no mode change; link back on its own. Recorded in the backup video (`npm run demo:video`). Also done in the built-in simulator |
| T5 Mission upload | Draw an area, upload it, read the JSON back on the Pi | Waypoints match the polygon; upload acknowledged in the UI | **done in SITL** (to PX4) / Pi part: next semester | Upload → "waypoints ready" in the UI; Start → the survey (takeoff, waypoints, RTL) is uploaded to PX4 with the MAVLink mission protocol, PX4 acknowledges it and flies it. The Pi's `/autonomy/start_mission` is planned for next semester |
| T6 Offline operation | Disconnect the operator device from the Internet, load the UI from the Pi | All screens and cached map tiles load | **partial**: checked on the laptop with `TILES_ONLINE=false`; Pi hotspot not tried | See NF2 |
| T7 Post-mission review | Place a sample map and detection file on the Pi, open the review screen | Map and markers display at the right positions | **done** with simulator-written flight files | Review tab; positions match the live run |
| T8 Usability | 2–3 people outside the team plan a mission without help | Each completes it in < 5 min | **not started** | Planned for week 6 (Dec 6–12) |

## Midterm commitments (figures and schedule)

What the UI section of the midterm report promised, and where to see it. Screenshots come from `npm run test:ui` (`e2e/out/`).

| Midterm item | What was promised | Status | Evidence |
| --- | --- | --- | --- |
| Fig. 5 System context | Browser UI ↔ Pi (rosbridge + Node file server); QGC and RC stay independent | **partial**: Node server and rosbridge adapter written; not yet installed on the Pi. A read-only SiK/MAVLink source was added as a fallback | README "rosbridge"; `server/rosbridge-source.js` |
| Fig. 6 Mission sequence | Pre-mission: live health → upload → "waypoints ready" → start. In mission: telemetry if linked. Post-mission: download map and log | **done in sim** | `01_plan.png` (uploaded), `03_preflight_locked.png`, `05_link_lost.png`, `06_review.png` |
| Fig. 7 State machine | Ground states Idle → Planning → Uploaded → Armed → [flight, read-only] → Review; drop when a victim is found | **done in sim**: header shows MissionState plus the ground state (IDLE, PLANNING, UPLOADED, READY, REVIEW). "Armed" is shown as READY because the UI does not arm: mission_manager arms after Start | `01_plan.png`, `03_preflight_locked.png`, `04_live.png` |
| Fig. 8 Wireframe 1 Planning | Map with cached tiles, Altitude, Spacing, Payload drop "first victim", Upload | **done** | `01_plan.png` |
| Fig. 8 Wireframe 2 Pre-flight | Battery, PX4 health, position estimate, camera + FPGA, thermal, RC link; Start locked until all pass | **done** (RC link unknown through rosbridge until `failsafe_flags` is subscribed) | `03_preflight_locked.png` |
| Fig. 8 Wireframe 3 Telemetry | "Showing last known data (stale)", link lost, battery / altitude / mode, position trail | **done** | `05_link_lost.png` |
| Fig. 8 Wireframe 4 Review | Map from the Pi with victims and drop point, Download log, Export report | **done** with a coverage map (not a stitched image) | `06_review.png`, `07_report.png` |
| Week 1 | SITL and rosbridge running; React shell; live vehicle status and battery | React shell and live status **done** (sim); **SITL + rosbridge not done** (no ROS/WSL on this laptop yet) | |
| Week 2 | Mission planning screen; upload service tested in simulation (T1, T2, T5) | Planning + upload **done** (sim); T2 measured locally; T1 not started | |
| Week 3 | Pre-flight checklist with sensor and FPGA status; stale data (T3) | **done** (sim) | |
| Week 4 | UI on the Pi hotspot at the field; offline map tiles (T6) | Offline tiles **done**; **Pi hotspot not done** | |
| Week 5 | Link-loss test (T4); post-mission review with the real map (T7) | **done** with simulated flights; real map waits on map_logger | |
| Week 6 | Usability test (T8); polish | **not started** | |


## Not covered by the midterm, added

- Emergency RTL / Land bar (two-click confirm), server-enforced command policy (`ENABLE_EMERGENCY_CMDS`, `ENABLE_DIRECT_CONTROL`).
- Safety events from `safety_monitor` listed live and in the report.
- Simulated link cut for demos and T3/T4 rehearsal.

## Notes for the team

- ARDUS-HW (FPGA repo, 2026-11-29) targets a DE10-Nano and streams raw OV9281 frames over TCP port 5000. `drone_perception/fpga_bridge` expects detection packets over UDP port 5005 from the Cora Z7 (`fpga.yaml`). The two sides need an agreed interface before targets can reach the UI from the FPGA.

- Failsafe parameters in the 2026-11-17 flight log differ from `params/px4_params.md`:
  - `COM_LOW_BAT_ACT=0`: warning only. The doc says Return at low, Land at critical.
  - `COM_OBL_RC_ACT=0`: Position mode. The doc says Return.

  They may have changed since. The UI does not touch them; check them before autonomous flights.
