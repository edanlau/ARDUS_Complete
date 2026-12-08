# Raised by safety_monitor when the mission must stop.

uint8 LOW_BATTERY=1
uint8 TOO_FAR_FROM_HOME=2
uint8 MISSION_TIMEOUT=3
uint8 GPS_INVALID=4
uint8 PERCEPTION_SILENT=5
uint8 PX4_LINK_LOST=6
uint8 TOO_HIGH=7

uint8 ACTION_RETURN=1
uint8 ACTION_LAND=2

std_msgs/Header header
uint8 reason        # One of the reason constants
uint8 action        # ACTION_RETURN or ACTION_LAND
string detail       # e.g. "thermal_detector silent for 2.4 s"
