# What mission_manager is doing right now. Published at 10 Hz.

uint8 IDLE=0
uint8 PLAN=1
uint8 TAKEOFF=2
uint8 TRANSIT=3
uint8 SEARCH=4
uint8 INVESTIGATE=5
uint8 RETURN=6
uint8 COMPLETE=7
uint8 PILOT=8         # PX4 left Offboard (pilot on the RC, or a PX4 failsafe); the Pi is hands off

std_msgs/Header header
uint8 state                 # One of the constants above
string state_name           # The same state by name, e.g. "TAKEOFF", for people reading the topic
uint32 current_waypoint     # Index into the survey waypoints
uint32 total_waypoints
string detail               # Human-readable reason, e.g. "waiting for GPS"
bool home_set               # False until the mission starts (leaves IDLE)
geometry_msgs/Point home    # Where the mission started, in metres: local ENU, frame "map",
                            # like /autonomy/pose. Waypoints and the distance limit count from here.
