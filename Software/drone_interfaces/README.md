# drone_interfaces

Message and service definitions only; no code. Built with `ament_cmake` because
ROS generates the Python and C++ classes for each type at build time.

| Type | Purpose |
| --- | --- |
| `msg/Target` | One located person or object |
| `msg/TargetArray` | All targets found so far |
| `msg/MissionState` | What `mission_manager` is doing |
| `msg/SafetyEvent` | Why `safety_monitor` wants the drone home |
| `srv/FlightCommand` | `mission_manager` → `offboard_controller`: start offboard, Return, Land, disarm |
| `srv/PlanSurvey` | `mission_manager` → `survey_planner`: area in, waypoints out |

After adding a type: list it in `CMakeLists.txt`, rebuild, and check with
`ros2 interface show drone_interfaces/msg/<Name>`.
