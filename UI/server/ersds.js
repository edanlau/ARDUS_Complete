// Names, constants and tunables taken from the ERSDS ROS 2 workspace, so the UI
// speaks the same language as the drone:
//   drone_interfaces/msg/*.msg, drone_interfaces/srv/*.srv  -> constants below
//   drone_bringup/config/*.yaml                             -> loadErsdsConfig()
// Keep this file in sync when those change.

import fs from 'fs';
import path from 'path';
import YAML from 'yaml';

// drone_interfaces/msg/MissionState.msg
export const MISSION_STATE = { IDLE: 0, PLAN: 1, TAKEOFF: 2, TRANSIT: 3, SEARCH: 4, INVESTIGATE: 5, RETURN: 6, COMPLETE: 7 };
export const MISSION_STATE_NAME = invert(MISSION_STATE);
export const MISSION_ACTIVE_STATES = [MISSION_STATE.PLAN, MISSION_STATE.TAKEOFF, MISSION_STATE.TRANSIT, MISSION_STATE.SEARCH, MISSION_STATE.INVESTIGATE, MISSION_STATE.RETURN];

// drone_interfaces/msg/SafetyEvent.msg
export const SAFETY_REASON = { LOW_BATTERY: 1, TOO_FAR_FROM_HOME: 2, MISSION_TIMEOUT: 3, GPS_INVALID: 4, PERCEPTION_SILENT: 5, PX4_LINK_LOST: 6 };
export const SAFETY_REASON_NAME = invert(SAFETY_REASON);
export const SAFETY_ACTION = { RETURN: 1, LAND: 2 }; // ACTION_RETURN, ACTION_LAND
export const SAFETY_ACTION_NAME = invert(SAFETY_ACTION);

// drone_interfaces/msg/Target.msg
export const TARGET_SENSOR = { VISIBLE: 1, THERMAL: 2, BOTH: 3 };
export const TARGET_SENSOR_NAME = invert(TARGET_SENSOR);

// drone_interfaces/srv/FlightCommand.srv
export const FLIGHT_COMMAND = { START_OFFBOARD: 1, RETURN: 2, LAND: 3, DISARM: 4 };

// px4_msgs/msg/VehicleStatus nav_state values (PX4 v1.17)
export const PX4_NAV_STATE = {
  0: 'MANUAL', 1: 'ALTCTL', 2: 'POSCTL', 3: 'AUTO_MISSION', 4: 'AUTO_LOITER', 5: 'AUTO_RTL',
  6: 'POSITION_SLOW', 10: 'ACRO', 12: 'DESCEND', 13: 'TERMINATION', 14: 'OFFBOARD', 15: 'STAB',
  17: 'AUTO_TAKEOFF', 18: 'AUTO_LAND', 19: 'AUTO_FOLLOW_TARGET', 20: 'AUTO_PRECLAND', 21: 'ORBIT',
};
export const PX4_NAV = Object.fromEntries(Object.entries(PX4_NAV_STATE).map(([k, v]) => [v, Number(k)]));
export const PX4_ARMING_STATE = { DISARMED: 1, ARMED: 2 };

// ROS 2 topics and services the UI reads (from the node docstrings in the repo).
// PX4 topics carry a version suffix (_v1, ...) that depends on the firmware; the
// rosbridge adapter resolves them at runtime against `ros2 topic list`.
export const ROS = {
  px4: {
    vehicleStatus: { pattern: /^\/fmu\/out\/vehicle_status(_v\d+)?$/, type: 'px4_msgs/msg/VehicleStatus' },
    globalPosition: { pattern: /^\/fmu\/out\/vehicle_global_position(_v\d+)?$/, type: 'px4_msgs/msg/VehicleGlobalPosition' },
    localPosition: { pattern: /^\/fmu\/out\/vehicle_local_position(_v\d+)?$/, type: 'px4_msgs/msg/VehicleLocalPosition' },
    battery: { pattern: /^\/fmu\/out\/battery_status(_v\d+)?$/, type: 'px4_msgs/msg/BatteryStatus' },
    gps: { pattern: /^\/fmu\/out\/(vehicle_gps_position|sensor_gps)(_v\d+)?$/, type: 'px4_msgs/msg/SensorGps' },
    home: { pattern: /^\/fmu\/out\/home_position(_v\d+)?$/, type: 'px4_msgs/msg/HomePosition' },
  },
  missionState: { name: '/autonomy/mission_state', type: 'drone_interfaces/msg/MissionState' },
  safetyEvent: { name: '/autonomy/safety_event', type: 'drone_interfaces/msg/SafetyEvent' },
  targets: { name: '/perception/targets', type: 'drone_interfaces/msg/TargetArray' },
  rgbDetections: { name: '/perception/rgb/detections', type: 'vision_msgs/msg/Detection2DArray' },
  thermalDetections: { name: '/perception/thermal/detections', type: 'vision_msgs/msg/Detection2DArray' },
  planSurvey: { name: '/autonomy/plan_survey', type: 'drone_interfaces/srv/PlanSurvey' },
  flightCommand: { name: '/autonomy/flight_command', type: 'drone_interfaces/srv/FlightCommand' },

  // PROPOSED, not in the repo yet: agree with the autonomy team before relying on these.
  proposed: {
    startMission: { name: '/autonomy/start_mission', type: 'drone_interfaces/srv/StartMission' },
    computeBattery: { name: '/system/compute_battery', type: 'sensor_msgs/msg/BatteryState' },
    cpuTemperature: { name: '/system/cpu_temperature', type: 'sensor_msgs/msg/Temperature' },
  },
};

// Defaults mirror the YAML files in drone_bringup/config at the time of writing.
// Used only if those files cannot be read (e.g. the UI is run outside the repo).
const DEFAULTS = {
  mission: {
    area_latitudes: [47.398, 47.398, 47.3989, 47.3989],
    area_longitudes: [8.546, 8.5473, 8.5473, 8.546],
    takeoff_altitude_m: 5.0, search_altitude_m: 20.0, cruise_speed_m_s: 5.0,
    track_overlap: 0.2, investigate_targets: true, investigate_hold_s: 3.0,
  },
  safety: { min_battery_percent: 30.0, max_distance_from_home_m: 500.0, max_mission_time_s: 900.0, heartbeat_timeout_s: 2.0 },
  cameras: {
    rgb: { width_px: 1280, height_px: 720, hfov_deg: 62.2, vfov_deg: 48.8 },
    thermal: { width_px: 256, height_px: 192, hfov_deg: 56.0, vfov_deg: 42.0 },
  },
  perception: {
    rgb_min_confidence: 0.5, thermal_threshold: 0.6, person_min_area_m2: 0.15, person_max_area_m2: 2.0,
    merge_distance_m: 5.0, confirm_hits: 3,
  },
};

/** Read the ROS parameter files ("/**: ros__parameters: ...") from drone_bringup/config. */
export function loadErsdsConfig(dir, missionFile = 'mission_sim.yaml') {
  const found = [];
  const read = (key, file) => {
    try {
      const doc = YAML.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      const params = doc?.['/**']?.ros__parameters;
      if (params) {
        found.push(file);
        return { ...DEFAULTS[key], ...params };
      }
    } catch {
      // fall through to defaults
    }
    return { ...DEFAULTS[key] };
  };
  return {
    dir,
    missionFile,
    mission: read('mission', missionFile),
    safety: read('safety', 'safety.yaml'),
    cameras: read('cameras', 'cameras.yaml'),
    perception: read('perception', 'perception.yaml'),
    found,
  };
}

/** Search-area corners from a mission YAML, ignoring the all-zero placeholder in mission.yaml. */
export function areaFromMission(mission) {
  const lats = mission.area_latitudes || [];
  const lons = mission.area_longitudes || [];
  const area = lats.map((lat, i) => ({ lat, lon: lons[i] })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
  return area.every((p) => p.lat === 0 && p.lon === 0) ? [] : area;
}

function invert(obj) {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [v, k]));
}
