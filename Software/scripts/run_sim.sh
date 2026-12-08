#!/usr/bin/env bash
# Start the whole simulation from one terminal: PX4 SITL + Gazebo, the XRCE
# agent and our ROS 2 nodes (sim.launch.py), plus a window to watch them.
#
#   scripts/run_sim.sh                     # baylands world, no perception
#   scripts/run_sim.sh -w forest           # another world
#   scripts/run_sim.sh -m distance_limit   # a test scenario: drone_bringup/config/missions/<name>.yaml
#                                          # (or a path to any scenario .yaml); -m list shows them
#   scripts/run_sim.sh -p                  # with the down camera and perception nodes
#   scripts/run_sim.sh -b                  # colcon build first
#   scripts/run_sim.sh -n                  # no watch window (e.g. over SSH)
#
# This terminal becomes the pxh> console. Fly as usual:
#   commander mode offboard
#   commander arm
# Type `shutdown` (or Ctrl+C) here to stop everything.
#
# Environment overrides: PX4_DIR (default ~/PX4-Autopilot),
# ROS2_WS (default: the workspace this script lives in),
# PX4_GZ_NO_FOLLOW=1 (Gazebo camera does not follow the drone),
# PX4_GZ_FOLLOW_OFFSET_X/Y/Z (camera offset from the drone, default -2 -2 2 m).

set -eo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# The workspace is the folder that holds the src/ folder this script is in, at any
# depth (e.g. ~/ros2_px4_ws for ~/ros2_px4_ws/src/ERSDS/Software/scripts).
find_ws() {
    local d="$SCRIPT_DIR"
    while [[ "$d" != / ]]; do
        [[ "$(basename "$d")" == src ]] && { dirname "$d"; return 0; }
        d="$(dirname "$d")"
    done
    return 1
}
ROS2_WS="${ROS2_WS:-$(find_ws || true)}"
[[ -n "$ROS2_WS" ]] || {
    echo "Cannot find the ROS workspace: this script is not inside a src/ folder. Set ROS2_WS."
    exit 1
}
PX4_DIR="${PX4_DIR:-$HOME/PX4-Autopilot}"
RUNS_DIR="$HOME/ersds_sim_runs"
LAUNCH_LOG="$RUNS_DIR/latest_launch.log"
MISSIONS_DIR="$(realpath -m "$SCRIPT_DIR/../drone_bringup/config/missions")"

WORLD="${PX4_GZ_WORLD:-baylands}"
MISSION=""
PERCEPTION=false
BUILD=false
WATCH=true

usage() { sed -n '2,21p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }

list_missions() {
    echo "Scenarios in $MISSIONS_DIR:"
    for f in "$MISSIONS_DIR"/*.yaml; do
        [[ -e "$f" ]] || { echo "  (none)"; return; }
        # Name, then the file's first line ("# Scenario: ...") as a description.
        printf '  %-24s %s\n' "$(basename "$f" .yaml)" \
            "$(sed -n '1s/^# *Scenario: *//p' "$f")"
    done
}

while getopts "w:m:pbnh" opt; do
    case "$opt" in
        w) WORLD="$OPTARG" ;;
        m) MISSION="$OPTARG" ;;
        p) PERCEPTION=true ;;
        b) BUILD=true ;;
        n) WATCH=false ;;
        h) usage 0 ;;
        *) usage 1 ;;
    esac
done

# --- Checks -----------------------------------------------------------------
[[ -d "$PX4_DIR" ]] || { echo "PX4 not found at $PX4_DIR (set PX4_DIR)"; exit 1; }
[[ -f "$PX4_DIR/Tools/simulation/gz/worlds/$WORLD.sdf" ]] || {
    echo "Unknown world '$WORLD'. Available:"
    ls "$PX4_DIR/Tools/simulation/gz/worlds/" | sed -n 's/\.sdf$//p' | sed 's/^/  /'
    exit 1
}

# -m: a scenario name from config/missions/, or a path to a .yaml file. The
# launch gets the source file itself, so a new scenario needs no rebuild.
MISSION_FILE=""
if [[ "$MISSION" == "list" ]]; then
    list_missions; exit 0
elif [[ -n "$MISSION" ]]; then
    if [[ -f "$MISSION" ]]; then
        MISSION_FILE="$(realpath "$MISSION")"
    elif [[ -f "$MISSIONS_DIR/${MISSION%.yaml}.yaml" ]]; then
        MISSION_FILE="$MISSIONS_DIR/${MISSION%.yaml}.yaml"   # "lawnmower" or "lawnmower.yaml"
    else
        echo "Unknown scenario '$MISSION'."
        list_missions
        exit 1
    fi
fi

# --- Environment ------------------------------------------------------------
# ROS setup scripts read unset variables, so no `set -u` in this script.
source /opt/ros/jazzy/setup.bash
if $BUILD; then
    echo ">>> Building workspace"
    (cd "$ROS2_WS" && colcon build --symlink-install)
fi
[[ -f "$ROS2_WS/install/setup.bash" ]] || {
    echo "No build in $ROS2_WS/install; run with -b"; exit 1; }
source "$ROS2_WS/install/setup.bash"

# --- Clear leftovers from an earlier run --------------------------------------
# A Gazebo server still running makes PX4 join it, in the wrong world; a stray
# agent holds UDP port 8888.
pkill -f "gz sim" 2>/dev/null && echo ">>> Stopped a leftover Gazebo server" && sleep 1 || true
pkill -x MicroXRCEAgent 2>/dev/null && echo ">>> Stopped a leftover XRCE agent" || true
# Our nodes from an earlier run whose terminal was closed: a second set would
# also stream setpoints to PX4 and publish mission_state. The nodes stop cleanly
# on SIGINT. The launch is sent SIGINT too, but one started by an older version of
# this script ignores it (and SIGTERM would leave its nodes running), so whatever
# is left after a few seconds is killed.
# Anchored on the python3 process itself, so a shell or editor whose command
# line merely mentions these is left alone.
OLD_LAUNCH="^[^ ]*python3[^ ]* [^ ]*/ros2 launch drone_bringup sim\.launch\.py"
OLD_NODES="^[^ ]*python3[^ ]* $ROS2_WS/install/drone_(autonomy|perception)/lib/"
if pgrep -f "$OLD_LAUNCH" >/dev/null || pgrep -f "$OLD_NODES" >/dev/null; then
    echo ">>> Stopping leftover ROS nodes from an earlier run"
    pkill -INT -f "$OLD_NODES" 2>/dev/null || true
    pkill -INT -f "$OLD_LAUNCH" 2>/dev/null || true
    for _ in $(seq 20); do  # Up to 10 s for the nodes; the launch may never exit
        pgrep -f "$OLD_NODES" >/dev/null || break
        sleep 0.5
    done
    pkill -KILL -f "$OLD_NODES" 2>/dev/null || true
    pkill -KILL -f "$OLD_LAUNCH" 2>/dev/null || true
fi

# --- ROS 2 side: agent + nodes, in the background ----------------------------
if $PERCEPTION; then
    MODEL=gz_x500_mono_cam_down
    LAUNCH_ARGS=(perception:=true
        "gz_camera_topic:=/world/$WORLD/model/x500_mono_cam_down_0/link/camera_link/sensor/imager/image")
else
    MODEL=gz_x500
    LAUNCH_ARGS=()
fi
if [[ -n "$MISSION_FILE" ]]; then
    LAUNCH_ARGS+=("mission:=$MISSION_FILE")
    SCENARIO_NOTE="scenario: $MISSION_FILE"
else
    SCENARIO_NOTE="scenario: none (mission_sim.yaml as it is)"
fi

mkdir -p "$RUNS_DIR"
echo ">>> Starting agent and nodes, $SCENARIO_NOTE (output: $LAUNCH_LOG)"
echo ">>> $SCENARIO_NOTE" >"$LAUNCH_LOG"
# Own session, so Ctrl+C at pxh> reaches only PX4 and cleanup stops this cleanly.
# bash starts background jobs with SIGINT ignored, and ros2 launch then never
# sees it (and SIGTERM makes it exit at once, leaving its nodes running).
# --default-signal=INT restores SIGINT, so cleanup's SIGINT shuts it down properly.
setsid env --default-signal=INT ros2 launch drone_bringup sim.launch.py "${LAUNCH_ARGS[@]}" \
    >>"$LAUNCH_LOG" 2>&1 </dev/null &
LAUNCH_PID=$!

cleanup() {
    trap - EXIT INT TERM HUP
    echo ">>> Stopping ROS nodes and Gazebo"
    # ros2 launch stops its nodes on SIGINT (restored at start, see above).
    kill -INT "$LAUNCH_PID" 2>/dev/null || true
    for _ in $(seq 20); do kill -0 "$LAUNCH_PID" 2>/dev/null || break; sleep 0.5; done
    kill -KILL -- "-$LAUNCH_PID" 2>/dev/null || true
    pkill -f "gz sim" 2>/dev/null || true
}
trap cleanup EXIT
# HUP: the terminal window was closed. Without this the nodes outlive it.
trap 'exit 129' HUP
trap 'exit 130' INT TERM

# --- Watch window: node output and mission state -----------------------------
if $WATCH && [[ -n "$DISPLAY$WAYLAND_DISPLAY" ]] && command -v gnome-terminal >/dev/null; then
    ME=$$
    # Each tab ends on its own when this script exits.
    gnome-terminal --window --title="ERSDS nodes" -- bash -c \
        "tail --pid=$ME -n +1 -F '$LAUNCH_LOG'" 2>/dev/null || true
    gnome-terminal --tab --title="mission_state" -- bash -c "
        source /opt/ros/jazzy/setup.bash; source '$ROS2_WS/install/setup.bash'
        ros2 run drone_autonomy mission_watch & ECHO=\$!
        tail --pid=$ME -f /dev/null; kill \$ECHO" 2>/dev/null || true
elif $WATCH; then
    echo ">>> No desktop terminal available; watch with: tail -f $LAUNCH_LOG"
fi

# --- Gazebo camera follows the drone ------------------------------------------
# PX4 v1.17 does not set this up at all; later versions send it once at startup,
# usually before the Gazebo window is ready to receive it. Wait until both the
# window's camera plugin (/gui/currently_tracked) and the drone's model topics
# are up, then send it.
follow_camera() {
    local name="$1" topics
    local offset="x: ${PX4_GZ_FOLLOW_OFFSET_X:--2.0}, y: ${PX4_GZ_FOLLOW_OFFSET_Y:--2.0}, z: ${PX4_GZ_FOLLOW_OFFSET_Z:-2.0}"
    local deadline=$((SECONDS + 180))
    while (( SECONDS < deadline )) && kill -0 "$$" 2>/dev/null; do
        topics="$(gz topic -l 2>/dev/null || true)"
        if [[ "$topics" == *"/gui/currently_tracked"* && "$topics" == *"/model/$name/"* ]]; then
            sleep 2  # Let the window add the model to its scene.
            for _ in 1 2 3; do
                gz topic -t /gui/track -m gz.msgs.CameraTrack -p \
                    "track_mode: FOLLOW, follow_target: {name: '$name'}, follow_offset: {$offset}, follow_pgain: 1.0, track_pgain: 1.0" \
                    >/dev/null 2>&1 || true
                sleep 1
            done
            return 0
        fi
        sleep 2
    done
}

if [[ -z "$PX4_GZ_NO_FOLLOW" && -n "$DISPLAY$WAYLAND_DISPLAY" ]]; then
    follow_camera "${MODEL#gz_}_0" &   # gz_x500 -> x500_0, as PX4 names it
fi

# --- PX4 + Gazebo in the foreground: this terminal is the pxh> console --------
echo ">>> Starting PX4 + Gazebo: world=$WORLD model=$MODEL"
echo ">>> To fly: commander mode offboard, then commander arm (within 10 s)"
cd "$PX4_DIR"
PX4_GZ_WORLD="$WORLD" make px4_sitl "$MODEL" || true

# If the launch died early, show why.
if ! kill -0 "$LAUNCH_PID" 2>/dev/null; then
    echo ">>> ros2 launch had exited; last lines of $LAUNCH_LOG:"
    tail -n 20 "$LAUNCH_LOG"
fi
