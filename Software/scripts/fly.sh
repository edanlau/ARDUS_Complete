#!/usr/bin/env bash
# Start the real-drone stack on the Pi (drone.launch.py) in a tmux session
# called "fly": the launch log on top, mission_watch along the bottom.
#
#   scripts/fly.sh                       # mission.yaml alone (5 m hover test)
#   scripts/fly.sh -m field_square       # a scenario: drone_bringup/config/missions/<name>.yaml
#                                        # (or a path to any scenario .yaml); -m list shows them
#   scripts/fly.sh -p                    # also the thermal camera and perception nodes
#   scripts/fly.sh -d                    # start without opening it (e.g. from a script)
#   scripts/fly.sh -a                    # open (attach to) the running session
#   scripts/fly.sh -s                    # stop the stack cleanly (closes the flight recording)
#
# The stack must be restarted before every flight: after COMPLETE or PILOT the
# mission does not start again. So between flights: fly.sh -s, then fly.sh -m <next>.
#
# In the session: Ctrl-b d leaves it running in the background (also over SSH:
# a Wi-Fi drop does not stop the stack). Ctrl-c in the top half stops it.
#
# Environment overrides: ROS2_WS (default: the workspace this script lives in),
# PX4_SERIAL (default /dev/ttyAMA0), PX4_BAUD (default 921600).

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
MISSIONS_DIR="$(realpath -m "$SCRIPT_DIR/../drone_bringup/config/missions")"
SESSION=fly

MISSION=""
PERCEPTION=false
OPEN=true
ACTION=start

usage() { sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }

list_missions() {
    echo "Scenarios in $MISSIONS_DIR:"
    for f in "$MISSIONS_DIR"/*.yaml; do
        [[ -e "$f" ]] || { echo "  (none)"; return; }
        printf '  %-24s %s\n' "$(basename "$f" .yaml)" \
            "$(sed -n '1s/^# *Scenario: *//p' "$f")"
    done
}

while getopts "m:pdash" opt; do
    case "$opt" in
        m) MISSION="$OPTARG" ;;
        p) PERCEPTION=true ;;
        d) OPEN=false ;;
        a) ACTION=attach ;;
        s) ACTION=stop ;;
        h) usage 0 ;;
        *) usage 1 ;;
    esac
done

# What a running stack looks like. Anchored so these never match this script
# or a shell that merely mentions them.
AGENT="^MicroXRCEAgent serial"
LAUNCH="^[^ ]*python3[^ ]* [^ ]*/ros2 launch drone_bringup drone\.launch\.py"
NODES="^[^ ]*python3[^ ]* [^ ]*/install/drone_(autonomy|perception)/lib/"
BAG="^[^ ]*python3[^ ]* [^ ]*/ros2 bag record"
running() { pgrep -f "$AGENT" >/dev/null || pgrep -f "$LAUNCH" >/dev/null || pgrep -f "$NODES" >/dev/null; }

open_session() {
    if [[ -t 0 && -t 1 ]]; then
        if [[ -n "$TMUX" ]]; then tmux switch-client -t "$SESSION"; else tmux attach -t "$SESSION"; fi
    else
        echo "Not a terminal, so not opening it. From a terminal: $0 -a"
    fi
}

# --- Stop ---------------------------------------------------------------------
if [[ "$ACTION" == stop ]]; then
    if ! running; then
        echo "Not running."
    else
        echo ">>> Stopping the stack (Ctrl-c, as by hand, so the recording is closed properly)"
        if tmux has-session -t "$SESSION" 2>/dev/null; then
            tmux send-keys -t "$SESSION:0.1" C-c 2>/dev/null || true
            tmux send-keys -t "$SESSION:0.0" C-c 2>/dev/null || true
        else
            pkill -INT -f "$LAUNCH" 2>/dev/null || true   # Started some other way
        fi
        for _ in $(seq 40); do  # Up to 20 s: the bag recorder closes its file last
            running || pgrep -f "$BAG" >/dev/null || break
            sleep 0.5
        done
        if running || pgrep -f "$BAG" >/dev/null; then
            echo ">>> Still running after 20 s; forcing it"
            for p in "$NODES" "$BAG" "$AGENT" "$LAUNCH"; do pkill -INT -f "$p" 2>/dev/null || true; done
            sleep 3
            for p in "$NODES" "$BAG" "$AGENT" "$LAUNCH"; do pkill -KILL -f "$p" 2>/dev/null || true; done
        fi
        echo "Stopped. Recording: $(ls -d "$HOME"/ersds_flights/*/ 2>/dev/null | tail -1)"
    fi
    tmux kill-session -t "$SESSION" 2>/dev/null || true
    exit 0
fi

# --- Attach -------------------------------------------------------------------
if [[ "$ACTION" == attach ]]; then
    tmux has-session -t "$SESSION" 2>/dev/null || { echo "No '$SESSION' session. Start one: $0"; exit 1; }
    open_session
    exit 0
fi

# --- Start --------------------------------------------------------------------
# -m: a scenario name from config/missions/, or a path to a .yaml file.
MISSION_ARG=""
if [[ "$MISSION" == "list" ]]; then
    list_missions; exit 0
elif [[ -n "$MISSION" ]]; then
    if [[ -f "$MISSION" ]]; then
        MISSION_ARG="mission:=$(realpath "$MISSION")"
    elif [[ -f "$MISSIONS_DIR/${MISSION%.yaml}.yaml" ]]; then
        MISSION_ARG="mission:=${MISSION%.yaml}"   # The launch finds it in its installed copy
    else
        echo "Unknown scenario '$MISSION'."
        list_missions
        exit 1
    fi
fi

command -v tmux >/dev/null || { echo "tmux is not installed: sudo apt install tmux"; exit 1; }
[[ -f "$ROS2_WS/install/setup.bash" ]] || {
    echo "No build in $ROS2_WS/install; run colcon build there first"; exit 1; }
[[ -e "${PX4_SERIAL:-/dev/ttyAMA0}" ]] || {
    echo "${PX4_SERIAL:-/dev/ttyAMA0} not found. UART on? (dtparam=uart0=on) Or set PX4_SERIAL."; exit 1; }

if running; then
    echo "The stack is already running. A mission only starts once per run, so stop it"
    echo "first to start another:  $0 -s   (or watch it: $0 -a)"
    exit 1
fi
tmux kill-session -t "$SESSION" 2>/dev/null || true  # Leftover session with nothing running

# Each pane sets up its own environment, so it does not depend on ~/.bashrc.
ENV="source /opt/ros/jazzy/setup.bash && source '$ROS2_WS/install/setup.bash'"
ENV+=" && export ROS_DOMAIN_ID=0 ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST"
LAUNCH_CMD="ros2 launch drone_bringup drone.launch.py${MISSION_ARG:+ $MISSION_ARG} perception:=$PERCEPTION"
LAUNCH_CMD+=" px4_serial:=${PX4_SERIAL:-/dev/ttyAMA0} px4_baud:=${PX4_BAUD:-921600}"

echo ">>> Starting: $LAUNCH_CMD"
tmux new-session -d -s "$SESSION" -x "$(tput cols 2>/dev/null || echo 120)" -y "$(tput lines 2>/dev/null || echo 40)"
tmux split-window -v -l 4 -t "$SESSION:0"   # Bottom: mission_watch (one updating line)
tmux send-keys -t "$SESSION:0.0" "clear; $ENV && $LAUNCH_CMD" Enter
tmux send-keys -t "$SESSION:0.1" "clear; $ENV && sleep 5 && ros2 run drone_autonomy mission_watch" Enter
tmux select-pane -t "$SESSION:0.0"

# Show what was loaded before handing over, so a wrong mission is caught here.
for _ in $(seq 30); do
    line=$(tmux capture-pane -p -J -t "$SESSION:0.0" | grep -m1 "ERSDS flight:" || true)
    err=$(tmux capture-pane -p -J -t "$SESSION:0.0" | grep -m1 -E "Caught exception|scenario not found" || true)
    [[ -n "$line" || -n "$err" ]] && break
    sleep 0.5
done
if [[ -n "$err" ]]; then
    echo "!!! The launch failed: $err"
elif [[ -n "$line" ]]; then
    echo ">>> ${line#*ERSDS flight: }"
fi
echo ">>> Ctrl-b d leaves it running; $0 -a reopens it; $0 -s stops it."

$OPEN && open_session
exit 0
