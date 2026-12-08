// Client-side copies of the ERSDS interface constants (see server/ersds.js).

// drone_interfaces/msg/MissionState.msg, in flight order
export const MISSION_STEPS = ['IDLE', 'PLAN', 'TAKEOFF', 'TRANSIT', 'SEARCH', 'INVESTIGATE', 'RETURN', 'COMPLETE'];
export const MISSION_TONE = {
  IDLE: 'grey', PLAN: 'blue', TAKEOFF: 'blue', TRANSIT: 'blue', SEARCH: 'green', INVESTIGATE: 'amber', RETURN: 'amber', COMPLETE: 'green',
};
export const MISSION_HELP = {
  IDLE: 'Waiting for a mission',
  PLAN: 'survey_planner is turning the area into waypoints',
  TAKEOFF: 'Climbing to takeoff altitude',
  TRANSIT: 'Flying to the first waypoint',
  SEARCH: 'Flying the lawnmower pattern',
  INVESTIGATE: 'Holding over a target to confirm it',
  RETURN: 'Returning home (PX4 Return mode)',
  COMPLETE: 'Landed: flight saved on board',
};

// drone_interfaces/msg/Target.msg
export const SENSOR_LABEL = { 1: 'visible', 2: 'thermal', 3: 'thermal + visible' };
export const SENSOR_COLOR = { 1: '#facc15', 2: '#fb923c', 3: '#f43f5e' };
