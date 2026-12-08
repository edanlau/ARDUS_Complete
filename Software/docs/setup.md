# ERSDS software: setup and operation

Computer engineering capstone project (CEG 4912 & CEG 4913): an autonomous
search and rescue drone (Holybro X500 V2, Pixhawk 6C, Raspberry Pi 5,
Cora Z7 FPGA, thermal camera).

The Pi runs ROS 2 Jazzy and decides where to fly and where the people are.
PX4 on the Pixhawk keeps flight control, GPS and failsafes.

## Simulator setup

For a development computer running Ubuntu 24.04. It runs PX4 in software
(SITL) with the drone simulated in Gazebo, and our ROS 2 Jazzy nodes fly it
exactly as they would fly the real drone. No hardware needed.

The Raspberry Pi on the drone is set up differently (no PX4 source, no Gazebo);
see [Raspberry Pi 5 notes](#raspberry-pi-5-notes).

1. Install PX4 (the simulated flight controller) and Gazebo Harmonic (the simulated world):
   ```
   git clone https://github.com/PX4/PX4-Autopilot.git --recursive ~/PX4-Autopilot
   bash ~/PX4-Autopilot/Tools/setup/ubuntu.sh      # reboot afterwards
   ```
2. Install ROS 2 Jazzy (`ros-jazzy-desktop`, `ros-dev-tools`) from the official guide, then
   `echo "source /opt/ros/jazzy/setup.bash" >> ~/.bashrc`
3. Python packages PX4 needs to build (do NOT add setuptools or -U; it breaks colcon):
   `pip install --user empy==3.3.4 pyros-genmsg --break-system-packages`
4. Create the workspace and build. `vcs import` also pulls `px4_msgs` and the
   Micro XRCE-DDS Agent (the PX4 ↔ ROS 2 bridge), which colcon builds with our packages:
   ```
   mkdir -p ~/ros2_px4_ws/src && cd ~/ros2_px4_ws/src
   git clone https://github.com/Henryy-Li/ERSDS.git
   vcs import < ERSDS/Software/dependencies.repos
   cd ~/ros2_px4_ws
   rosdep install --from-paths src --ignore-src -y     # apt packages from package.xml
   sudo apt install ros-jazzy-ros-gz-bridge            # Gazebo camera -> ROS
   colcon build --symlink-install
   echo "source ~/ros2_px4_ws/install/setup.bash" >> ~/.bashrc
   ```
   `--symlink-install` means edits to Python and YAML files take effect without rebuilding.
   Rebuild after adding a node, a message, or a new config file.
5. Start the simulation and check that it works:
   ```
   # Terminal 1: PX4 + Gazebo, X500 in the baylands world
   cd ~/PX4-Autopilot && PX4_GZ_WORLD=baylands make px4_sitl gz_x500

   # Terminal 2: the agent and our nodes
   ros2 launch drone_bringup sim.launch.py

   # Terminal 3: PX4 topics should be listed, and echo should print data
   ros2 topic list | grep fmu
   ros2 topic echo /fmu/out/vehicle_status_v<N> --once    # <N> from the list above
   ```
   The first `make` compiles PX4 and takes several minutes; later starts take seconds.
   Then fly it as described in [Running the simulation](#running-the-simulation).

## Running the simulation

**Quick start:** `src/ERSDS/Software/scripts/run_sim.sh` (from `~/ros2_px4_ws`) does steps 2–3 and 5
below in one terminal. It clears any leftover Gazebo server, starts the agent and nodes in
the background, opens a window with their output and `mission_state`, and makes the
current terminal the `pxh>` console. `shutdown` there stops everything. Options: `-w <world>`,
`-m <scenario>` (test scenario, below), `-p` (camera + perception), `-b` (build first),
`-n` (no extra window), `-h` (help).

**Test scenarios:** `-m <name>` loads `drone_bringup/config/missions/<name>.yaml` on top of
`mission_sim.yaml` and `safety.yaml`. A scenario lists only the settings it changes, and a
section named after a node (e.g. `safety_monitor:`) changes that node only. Each file says
what to expect. `-m list` shows them. To add one, copy a file there and edit it: no rebuild
needed for `run_sim.sh`. Without the script: `ros2 launch drone_bringup sim.launch.py
mission:=/full/path/to/scenario.yaml`.
The node output also goes to `~/ersds_sim_runs/latest_launch.log`.

To do it by hand:

1. **Build** after pulling or changing code:
   ```
   cd ~/ros2_px4_ws && colcon build --symlink-install && source install/setup.bash
   ```
2. **Start PX4 and Gazebo** (Terminal 1). Leave this terminal open: it is the `pxh>` console.
   ```
   cd ~/PX4-Autopilot && PX4_GZ_WORLD=baylands make px4_sitl gz_x500
   ```
   `PX4_GZ_WORLD` picks the world: any file name in
   `~/PX4-Autopilot/Tools/simulation/gz/worlds/` without `.sdf` (`baylands`, `forest`,
   `lawn`, `default`, ...). Without it you get `default`, an empty plane. To use one
   every time, add `export PX4_GZ_WORLD=baylands` to `~/.bashrc`.
3. **Start our nodes** (Terminal 2): `ros2 launch drone_bringup sim.launch.py`.
   This starts the XRCE agent, `offboard_controller`, `mission_manager`,
   `survey_planner` and `safety_monitor`, and makes a log folder in
   `~/ersds_sim_runs/<date_time>/`.
4. **Fly.** At the `pxh>` prompt, playing the pilot: `commander mode offboard`, then
   `commander arm` within 10 s (PX4 disarms again if it does not take off). The drone
   climbs to 5 m, flies the 10 m square in `waypoints_enu` of `mission_sim.yaml`
   (2 s hover at each corner), then `mission_manager` sends Return and PX4 lands at
   home and disarms on its own. About 35 s in all.
5. **Watch it:** `ros2 topic echo /autonomy/mission_state`. `state` goes 2 TAKEOFF,
   3 TRANSIT, 4 SEARCH, 6 RETURN, then 7 COMPLETE with detail `landed and disarmed`.
6. **Take over** at any time with `commander mode posctl`; `mission_manager` goes to
   PILOT and stops sending setpoints.
7. **Stop:** Ctrl+C in Terminal 2, then `shutdown` (or Ctrl+C) in Terminal 1.

**With the camera and perception nodes**, start PX4 with the camera model and tell the
launch file the world, because the default camera topic assumes the `default` world:
```
cd ~/PX4-Autopilot && PX4_GZ_WORLD=baylands make px4_sitl gz_x500_mono_cam_down
ros2 launch drone_bringup sim.launch.py perception:=true \
  gz_camera_topic:=/world/baylands/model/x500_mono_cam_down_0/link/camera_link/sensor/imager/image
```
Check the exact topic with `gz topic -l | grep image` while the simulation runs.

**If something is wrong:**

- *Gazebo opens a different world than `PX4_GZ_WORLD`:* a Gazebo server from an earlier
  run is still running in the background, and PX4 joins it instead of starting a new one.
  Stop it with `pkill -f "gz sim"`, then start PX4 again.
- *`colcon build --symlink-install` fails in `px4_msgs` with "failed to create symbolic
  link ... Is a directory":* it was once built without `--symlink-install`. Run
  `rm -rf build/px4_msgs install/px4_msgs` in `~/ros2_px4_ws` and build again (a few minutes).
- *Topics appear but `echo` prints nothing:* `px4_msgs` and your PX4 checkout are on
  different versions; check out matching commits of both.
- *The drone lands but stays armed:* something is publishing `/fmu/in/trajectory_setpoint`
  outside Offboard (see Conventions). `ros2 topic info -v /fmu/in/trajectory_setpoint`
  shows who.

## Running

| What | Command |
| --- | --- |
| Simulation | See [Running the simulation](#running-the-simulation) |
| Watch the mission | `ros2 topic echo /autonomy/mission_state` |
| Sensor bench test | `ros2 launch drone_bringup perception.launch.py` |
| Real drone | On the Pi: `scripts/fly.sh` (see below), or `ros2 launch drone_bringup drone.launch.py`, or at boot via `drone_bringup/systemd/ersds-drone.service` |
| One node alone | `ros2 run drone_autonomy survey_planner --ros-args --params-file <yaml>` |
| Tests and linters | `colcon test --packages-select drone_autonomy && colcon test-result --verbose` |

**Flying from the Pi:** `scripts/fly.sh` starts the stack in a tmux session called `fly`, with
the launch log on top and `mission_watch` along the bottom, and opens it. Over SSH from the
laptop:

```
ssh justin@<pi-address>
~/ros2_px4_ws/src/ERSDS/Software/scripts/fly.sh -m field_square   # start (no -m: the 5 m hover test)
~/ros2_px4_ws/src/ERSDS/Software/scripts/fly.sh -s                # stop after landing (closes the recording)
```

**At power-on** (optional): `drone_bringup/systemd/ersds-drone.service` runs `fly.sh` at boot,
with the scenario named in `~/ersds_boot_mission` (or the 5 m hover test without that file).
The header of that file has the install commands. With it enabled the stack runs whenever the
Pi has power, so arm only with the switch on Position; on the bench, `sudo systemctl stop
ersds-drone`.

Restart it before every flight: after COMPLETE or PILOT the mission does not start again,
and `fly.sh` refuses to start a second copy. In the session, Ctrl-b d leaves it running (a
Wi-Fi drop does not stop it either) and `fly.sh -a` reopens it. `-m list` shows the
scenarios, `-p` adds perception, `-h` shows everything.

**Which way a mission flies:** with `align_with_takeoff_heading: true` (set in
`mission.yaml` and `mission_sim.yaml`), the whole pattern is turned about the takeoff point
so its first leg points where the drone faces on the ground. Waypoints are written as if
facing East (x = ahead, y = to the left). Point the nose along the first row; the takeoff
log line gives its compass bearing ("first leg toward 056 deg"). Set it to `false` to fly
the waypoints as fixed East/North directions.

**Real drone options** (`ros2 launch drone_bringup drone.launch.py <options>`):

| Option | Default | What it does |
| --- | --- | --- |
| `mission:=<scenario>` | none | Loads `config/missions/<scenario>.yaml` on top of `mission.yaml` and `safety.yaml`, as `-m` does in the sim. A name is enough (`mission:=field_square`); anything with a `/` is a path. A name that does not exist stops the launch and lists the ones that do. With none, `mission.yaml` alone flies: a 5 m hover over the takeoff point. |
| `perception:=true` | `false` | Also starts the thermal camera driver and the perception nodes, and turns on the heartbeat checks `safety.yaml` enables. Needs `ros-jazzy-v4l2-camera` and a camera; leave it off until then. |
| `px4_serial:=` / `px4_baud:=` | `/dev/ttyAMA0` / `921600` | Pixhawk TELEM2 link; the baud must match `SER_TEL2_BAUD`. |

The first log line says what was loaded, for example
`ERSDS flight: mission.yaml + field_square.yaml, perception off`. Scenarios written for the
simulator (such as `soccer_field`) also work here, so check one before flying it.
`field_square` is the first real waypoint flight: a 10 m square at 5 m and 2 m/s.

## Raspberry Pi 5 notes

- GPIO UART to the Pixhawk is `/dev/ttyAMA0`. Enable it with `dtparam=uart0=on` in
  `/boot/firmware/config.txt` and add the user to the `dialout` group.
- Set `ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST` so ROS traffic stays off the FPGA Ethernet link.

## Conventions

- Subscribers to `/fmu/out/*` use BEST_EFFORT QoS, or they receive nothing.
- PX4 topic names carry version suffixes (`_v1`, `_v5`); check `ros2 topic list` after updating PX4.
- Send `trajectory_setpoint` to PX4 only while it is in Offboard. PX4's own modes
  (Position, Return, Land) publish to the same internal topic, and a setpoint from us
  fights them; outside Offboard, `offboard_controller` sends only the `offboard_control_mode` heartbeat.
- PX4 is NED (z down); ROS is ENU (z up). Convert only in `offboard_controller` and `target_localizer`.
- Every tunable number lives in `drone_bringup/config/*.yaml`, never in node code.
- `drone_autonomy` and `drone_perception` never import each other; they only share topics.
