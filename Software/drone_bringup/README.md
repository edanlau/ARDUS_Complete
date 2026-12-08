# drone_bringup

Starts everything. Holds no node code, only how the nodes are wired and tuned.

| Path | Contents |
| --- | --- |
| `launch/sim.launch.py` | PX4 SITL + Gazebo development |
| `launch/perception.launch.py` | Sensor bench test, no flight controller |
| `launch/drone.launch.py` | Real flights |
| `config/*.yaml` | Every tunable number |
| `drone_bringup/launch_helpers.py` | Code shared by the launch files |
| `systemd/ersds-drone.service` | Starts `drone.launch.py` at power-on |
