# ERSDS Software

The flight software for ERSDS, an autonomous search-and-rescue drone built for our
computer engineering capstone (CEG 4912 & CEG 4913). Once the pilot hands over control,
the drone takes off, sweeps a search area in rows like a lawnmower, flies home and
lands without anyone touching the controls.

## How it works

The work is split between two computers on the drone:

- **The flight controller** (a Pixhawk 6C running PX4) keeps the drone in the air: it
  holds it steady, reads GPS and takes over if something goes badly wrong.
- **The companion computer** (a Raspberry Pi 5 running ROS 2) decides where to fly and,
  as perception is added, where the people are.

```text
  Cameras ──> Perception (in progress) ──┐
                                          v
  Mission plan ──> Mission manager ──> Offboard controller ──> PX4 flight controller ──> Motors
                        ^                                            │
                        └──────────── Safety monitor <───────────────┘
                                   (battery, distance, height, time)
```

The software is made of small programs (ROS 2 *nodes*), each with one job:

| Node | Job |
| --- | --- |
| `mission_manager` | Runs the flight from start to finish: take off, fly each waypoint, come home. |
| `offboard_controller` | The only node that talks to PX4. Passes on where to fly and translates between ROS and PX4 coordinates. |
| `safety_monitor` | Watches battery, distance and height from home, GPS and flight time, and sends the drone home if any limit is crossed. |
| `mission_watch` | Shows the mission's progress on one readable line, for the person watching. |
| `survey_planner` | Will turn a search area on a map into rows to fly (in progress). |
| Perception nodes | Will find people with the visible camera (via an FPGA) and the thermal camera, and mark them on a map (in progress). |

## A flight, step by step

1. The drone is powered on and the software starts by itself.
2. The pilot arms the drone and flips a switch on the remote control to hand over.
3. The drone climbs and sweeps the area. The pattern turns with the drone: the first row
   goes straight ahead of where its nose pointed on the ground.
4. When the last row is done, it flies home, lands and switches its motors off.

At any moment the pilot can flip the switch back and fly by hand; the software then
lets go and does not try to take over again.

## Safety

Safety works in layers, so no single failure leaves the drone uncontrolled:

- **PX4's own failsafes** work even if the Pi fails: if the remote control link is lost, or the
  drone passes a geofence (120 m out, 60 m up), PX4 flies it home.
- **If the Pi stops sending commands** for one second, PX4 flies the drone home.
- **`safety_monitor`** sends the drone home when a mission limit is crossed: low battery,
  too far (100 m) or too high (50 m) from home, lost GPS, or too long in the air.
- **Missions are checked before takeoff.** A mission with a waypoint outside the limits is
  refused, and the drone never leaves the ground.
- **The pilot can always take over** from the remote control.

## Testing and results

- **Automated tests:** over 80 tests check every decision the software makes (when to take
  off, when a waypoint is reached, when to send the drone home) without needing a drone.
- **Simulation:** every mission and safety scenario has been flown against the real PX4
  autopilot in the Gazebo simulator: square and lawnmower patterns, pilot takeover, and
  each safety limit being crossed on purpose.
- **Real drone:** the drone has flown a hover and a full lawnmower sweep on its own.

## Built with

ROS 2 Jazzy · PX4 v1.17 · Python · Gazebo Harmonic · Ubuntu 24.04 · Raspberry Pi 5

## Folders

| Folder | Contents |
| --- | --- |
| `drone_autonomy/` | Flight logic: mission manager, offboard controller, safety monitor, survey planner |
| `drone_perception/` | Camera and detection nodes (in progress) |
| `drone_interfaces/` | The custom messages the nodes use to talk to each other |
| `drone_bringup/` | Start-up files and settings: missions, safety limits, camera settings |
| `scripts/` | One-command start for the simulator (`run_sim.sh`) and the drone (`fly.sh`) |
| `params/` | The flight controller's settings |
| `docs/` | [Setup and operation guide](docs/setup.md) and a commands cheat sheet |


