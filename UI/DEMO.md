# Demo script: Mission Control with the real PX4 autopilot

My part of the final demo (Dec 7–9), about **2 minutes**, live.

The UI runs against **PX4 SITL**: the real PX4 flight-control software (v1.18, SIH simulator), running in Docker on the laptop. The UI is the same one that will connect to the drone. Real drone integration is planned for next semester.

What is real and what is a stand-in (say it if asked, never hide it):

| Real | Stand-in (because the ROS 2 nodes are still stubs) |
| --- | --- |
| PX4 autopilot: arming, takeoff, mission flight, RTL, landing, battery, GPS | mission_manager: a stand-in uploads the plan to PX4 over the companion link (the Pi's role) |
| Mission Control UI, server, MAVLink telemetry adapter (validated 33/33 against PX4) | Perception: simulated people and thermal crops, placed in the search area |
| Telemetry link loss: every packet really dropped; PX4 really keeps flying | |

## The day before

- [ ] `npm install && npm run build` in `mission_control/`.
- [ ] Docker Desktop installed and starting. `docker pull px4io/px4-sitl:v1.18.0` done (170 MB, needs Internet once).
- [ ] Map tiles cached for offline use. Run `npm run demo:sitl -- --online` once at home, look at the search area (zoom in and out once), then stop it. The next normal run must print `OFFLINE (cache only)`.
- [ ] Backup video ready: `demo-video/ARDUS_mission_control_demo.mp4` (`npm run demo:video` re-records it). Copy it to a USB key too.
- [ ] Rehearse once with the Wi-Fi off.

## 5 minutes before

1. Start Docker Desktop (the launcher also starts it, but that takes up to a minute).
2. `npm run demo:sitl`. Wait for `Ready.` The browser opens on the Plan tab.
3. Full screen (F11). Close notifications and other apps.
4. Keep the backup video open in a second window, paused.

## Script (~2 min)

| Time | Screen | Do | Say |
| --- | --- | --- | --- |
| 0:00 | Plan | Point at the top-right indicator: "PX4 SITL v1.18.0 + autonomy stand-in · connected". | "This is Mission Control, the ground station I built for our search-and-rescue drone. It's connected to the real PX4 autopilot, the same flight software as on our Pixhawk, running in simulation on this laptop. The UI is exactly the one that will connect to the drone." |
| 0:15 | Plan | **Use default area** → **First victim** → **Upload mission**. | "The responder draws the search area. Line spacing comes from our thermal camera's footprint. Upload sends the plan to the drone side, which checks it and answers *waypoints ready*." |
| 0:30 | Pre-flight | Point at the green items; tick **All field checks done**; **Start mission**. | "Pre-flight checklist with live values from PX4: GPS fix, battery, pre-arm checks. Start stays locked until it's all green." |
| 0:40 | Live | Point at the header: AUTO_MISSION, ARMED, then the stepper TAKEOFF → SEARCH. | "PX4 arms, takes off and flies the lawnmower pattern on its own. The UI only watches. Every value shows how old it is." |
| 0:55 | Live | When a red target appears, click it. | "A person is detected, thermal plus visible. Detection is simulated for now; the display is what the real pipeline will feed." |
| 1:05 | Live | **Highlight**: click **Cut 15 s**. Point at the red banner and counter, the greyed cards, "Last known position", and the disabled RTL / Land. | "Now the radio link drops, as it would out of range. The UI loses everything within three seconds: red banner, every value greyed with its age, last known position. The emergency buttons are disabled because nothing can be sent: the safety pilot and PX4's failsafes are in charge. And the UI sends nothing on its own." |
| 1:25 | Live | Link comes back by itself. Point at the drone, which has moved on. | "Link back. PX4 kept flying the whole time. Losing the ground station never interrupts the mission." |
| 1:35 | Live | **Return home (RTL)** → **Click again: RETURN HOME**. Point at "RTL accepted by PX4" and AUTO_RTL. | "Emergency return: two clicks, so a stray tap can't trigger it. PX4 acknowledges and flies home." |
| 1:50 | Review | After COMPLETE (about 15 s), open **4 · Review**. Click a target to show its crop. | "After landing: the map stored on board. Track, ground covered, the people found, and a printable report for the rescue team." |
| 2:00 | | | "Everything you saw is validated against PX4 with recorded tests. Connecting it to the drone's radio is next semester." |

At sim speed ×3 the full mission takes about 85 s. The link cut and RTL fit inside it.

## If something goes wrong

| Problem | Fix |
| --- | --- |
| Launcher says Docker is not running | Start Docker Desktop, wait for the whale icon to stop moving, run again. |
| "Port 4000 is already in use" | Another Mission Control is running: close that terminal, or `npm run demo:sitl -- --port 4001`. |
| Start refused: "PX4 refused to arm" | Restart the launcher (Ctrl+C, run again): it starts a fresh PX4. |
| Map is a grey grid | Tiles not cached. The demo still works; say "offline mode". |
| Anything else, or less than a minute left | **Play the backup video.** It shows the same flow end to end. |
| Docker cannot run at all | `npm run demo`: the built-in simulator, no Docker needed (same UI, simulated drone). |

## Questions to expect

- **"Is this the real drone?"** No: it's the real PX4 autopilot software in simulation (SITL). The telemetry adapter is the one that will listen to the drone's radio, and it's validated against PX4 with 33 recorded checks. Real drone integration is next semester.
- **"Who flies the drone, the UI?"** No, by design (midterm report). The UI plans and starts; the onboard computer flies; the UI watches and has only RTL and Land. Here a stand-in plays the onboard computer, because our mission_manager node is still a stub.
- **"What happens if the laptop dies?"** Nothing, for the drone. That's the link-loss demo: PX4 keeps flying, and the RC pilot and PX4 failsafes stay in charge.
- **"Why Zurich?"** It's PX4 SITL's default home position, the one in our simulation config.
- **"Are the detections real?"** Simulated for now. The format is the one our perception nodes will publish.
