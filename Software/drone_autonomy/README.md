# drone_autonomy

The flying half. Decides where the drone goes; PX4 decides how.

| Node | Job |
| --- | --- |
| `offboard_controller` | The only node that sends commands to PX4. Streams setpoints at 20 Hz, sends Return and Land, converts ENU↔NED. |
| `mission_manager` | Flight state machine: Idle → Takeoff → Transit → Search → Return → Complete. |
| `survey_planner` | Service: search area + altitude + camera footprint → lawnmower waypoints. (stub) |
| `safety_monitor` | While the mission flies: battery with margin, mission time, distance, GPS, PX4 link, perception heartbeats → safety event → Return. |

Plain Python modules (no ROS imports, unit-tested in `test/`):

| Module | Holds |
| --- | --- |
| `mission_logic.py` | Every `mission_manager` decision. The node only feeds it inputs and acts on its output. |
| `safety_logic.py` | Every `safety_monitor` check. |
| `frames.py` | ENU ↔ NED position and yaw conversions. |
| `px4_io.py` | PX4 QoS profiles and topic names (not pure: imports `rclpy.qos`). |

## How a flight starts

The pilot arms in Position mode, then switches to Offboard on the RC.
`mission_manager` starts only when the drone is armed, in Offboard **and on the
ground**. Switching out of Offboard at any time hands control back to the pilot.
In simulation, `commander mode offboard` then `commander arm` in the PX4 console
play the pilot (mode first: with no RC, PX4 may refuse to arm in Position mode).

If `mission_manager` stops sending setpoints during Offboard, `offboard_controller`
stops streaming on purpose, so PX4's offboard-loss failsafe takes over.

## Tests

```
colcon test --packages-select drone_autonomy && colcon test-result --verbose
```

The logic tests also run without ROS: `python3 -m pytest test/test_mission_logic.py test/test_safety_logic.py test/test_frames.py test/test_messages_match.py`
from this folder.

Config: `drone_bringup/config/mission*.yaml`, `safety.yaml`, `px4_topics.yaml`.

## Testing safety_monitor in simulation

Change `safety.yaml` temporarily, relaunch `sim.launch.py` (no rebuild needed with
`--symlink-install`), and fly as usual. Each should end in `SAFETY: ...` in terminal 2
and `mission_state` going to RETURN:

| Check | Temporary setting |
| --- | --- |
| Mission time | `max_mission_time_s: 10.0` |
| Battery | `min_battery_percent: 99.0` (the simulated battery drains slowly from 100%) |

The distance check cannot be tested this way: `mission_manager` reads the same
`max_distance_from_home_m` and refuses to load a mission with waypoints beyond it. In flight
it only trips on drift, wind or a bad position estimate, which is what it is for.

The perception heartbeat checks are off in `safety.yaml` until `fpga_bridge` and
`thermal_detector` publish; as stubs they would send every flight home 2 s after takeoff.
