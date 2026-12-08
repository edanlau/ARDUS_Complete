// rosbridge source: the ROS 2 stack on the Raspberry Pi, through rosbridge_suite.
//
// *** NOT TESTED against the real Pi: the ERSDS nodes it listens to are still stubs.
// *** Tested only against a fake rosbridge server (test/rosbridge-source.test.js).
//
// On the Pi:   ros2 launch rosbridge_server rosbridge_websocket_launch.xml   (port 9090)
// Here:        SOURCE=rosbridge ROSBRIDGE_URL=ws://<pi-address>:9090 npm start
//
// Reads (names from the node docstrings in drone_autonomy / drone_perception):
//   /fmu/out/vehicle_status_v*, vehicle_global_position*, vehicle_local_position_v*,
//   battery_status*, vehicle_gps_position*, home_position*      (PX4 via uXRCE-DDS)
//   /autonomy/mission_state, /autonomy/safety_event, /perception/targets,
//   /perception/rgb/detections, /perception/thermal/detections   (ERSDS)
// Calls:
//   /autonomy/plan_survey      (exists in drone_interfaces)  plan preview from the Pi's planner
//   /autonomy/flight_command   (exists)                      RTL = RETURN, Land = LAND
//   /autonomy/start_mission    (PROPOSED, not in the repo)   Start mission
// Never publishes setpoints or vehicle commands: offboard_controller stays the only
// node that commands PX4.

import { Ros, Topic, Service } from 'roslib';
import { SourceBase } from './source-base.js';
import { ROS, PX4_NAV_STATE, MISSION_STATE_NAME, SAFETY_REASON_NAME, SAFETY_ACTION_NAME, FLIGHT_COMMAND } from './ersds.js';
import { fromEnu, pathLengthM } from './geo.js';
import { normalizeDrop } from './mission-upload.js';

// StartMission.srv (proposed): DROP_NONE=0, DROP_POINT=1, DROP_FIRST_TARGET=2
const DROP_MODE_CODE = { none: 0, point: 1, first_target: 2 };

const deg = (r) => (r * 180) / Math.PI;
const PX4_THROTTLE_MS = 200; // PX4 publishes some topics at 50-100 Hz; 5 Hz is plenty for the UI
const BATTERY_WARNING = { 0: 'NONE', 1: 'LOW', 2: 'CRITICAL', 3: 'EMERGENCY', 4: 'FAILED' };

export class RosbridgeSource extends SourceBase {
  constructor(opts) {
    super({ kind: 'rosbridge', label: 'rosbridge (Pi)', ...opts });
    this.untested = true;
    this.url = this.config.rosbridgeUrl;
    this.detail = `NOT TESTED: waiting on the Pi nodes. ${this.url}`;
    this.local = null; // last VehicleLocalPosition
    this.topics = [];
    this.knownTargetIds = new Set();
    this.resolved = {};
  }

  get capabilities() {
    return { startMission: true, emergency: true, direct: false, simControls: false, planService: true };
  }

  start() {
    this.connect();
  }

  stop() {
    super.stop();
    this.stopped = true;
    clearTimeout(this.retry);
    this.ros?.close();
  }

  connect() {
    if (this.stopped) return;
    const ros = new Ros({ url: this.url });
    this.ros = ros;
    ros.on('connection', () => {
      this.warnedUnreachable = false;
      this.log('info', `rosbridge connected (${this.url})`);
      this.discoverAndSubscribe();
    });
    ros.on('error', () => {}); // 'close' follows
    ros.on('close', () => {
      if (!this.link.everConnected && !this.warnedUnreachable) {
        this.warnedUnreachable = true;
        this.log('warn', `rosbridge not reachable at ${this.url}; retrying every 2 s. On the Pi: ros2 launch rosbridge_server rosbridge_websocket_launch.xml`);
      }
      this.markDown('rosbridge connection closed');
      this.unsubscribeAll();
      if (!this.stopped) this.retry = setTimeout(() => this.connect(), 2000);
    });
  }

  unsubscribeAll() {
    for (const t of this.topics) t.unsubscribe();
    this.topics = [];
  }

  /** PX4 topic names carry a firmware-dependent suffix; match them against the live topic list. */
  discoverAndSubscribe() {
    this.ros.getTopics(
      (res) => {
        const names = res.topics || [];
        this.resolved = {};
        for (const [key, spec] of Object.entries(ROS.px4)) {
          const hit = names.filter((n) => spec.pattern.test(n)).sort().pop();
          if (hit) this.resolved[key] = hit;
        }
        const missing = Object.keys(ROS.px4).filter((k) => !this.resolved[k]);
        if (missing.length) this.log('warn', `PX4 topics not found on the Pi: ${missing.join(', ')}. Is the uXRCE-DDS agent running?`);
        this.subscribeAll();
      },
      (err) => {
        this.log('warn', `Cannot list topics (${err}); using unsuffixed PX4 names`);
        this.resolved = { vehicleStatus: '/fmu/out/vehicle_status', globalPosition: '/fmu/out/vehicle_global_position', localPosition: '/fmu/out/vehicle_local_position', battery: '/fmu/out/battery_status', gps: '/fmu/out/vehicle_gps_position', home: '/fmu/out/home_position' };
        this.subscribeAll();
      },
    );
  }

  sub(name, type, cb, throttle = 0) {
    const t = new Topic({ ros: this.ros, name, messageType: type, throttle_rate: throttle, queue_length: 1 });
    t.subscribe((msg) => {
      try {
        cb(msg);
      } catch (e) {
        this.log('error', `Bad message on ${name}: ${e.message}`);
      }
    });
    this.topics.push(t);
  }

  subscribeAll() {
    const r = this.resolved;
    const P = ROS.px4;
    // Note: /fmu/out topics are BEST_EFFORT. If they show nothing through rosbridge
    // while `ros2 topic echo` works, it is a QoS mismatch on the rosbridge side.
    if (r.vehicleStatus) this.sub(r.vehicleStatus, P.vehicleStatus.type, (m) => this.onVehicleStatus(m), PX4_THROTTLE_MS);
    if (r.localPosition) this.sub(r.localPosition, P.localPosition.type, (m) => (this.local = m), PX4_THROTTLE_MS);
    if (r.globalPosition) this.sub(r.globalPosition, P.globalPosition.type, (m) => this.onGlobalPosition(m), PX4_THROTTLE_MS);
    if (r.battery) this.sub(r.battery, P.battery.type, (m) => this.onBattery(m), 1000);
    if (r.gps) this.sub(r.gps, P.gps.type, (m) => this.update('gps', { fixType: m.fix_type, satellites: m.satellites_used }), 1000);
    if (r.home) this.sub(r.home, P.home.type, (m) => m.valid_hpos !== false && this.update('home', { lat: m.lat, lon: m.lon, alt: m.alt }), 1000);

    this.sub(ROS.missionState.name, ROS.missionState.type, (m) => this.onMissionState(m), 100);
    this.sub(ROS.safetyEvent.name, ROS.safetyEvent.type, (m) => this.onSafetyEvent(m));
    this.sub(ROS.targets.name, ROS.targets.type, (m) => this.onTargets(m), 500);
    this.sub(ROS.thermalDetections.name, ROS.thermalDetections.type, (m) => this.update('thermal', { detections: (m.detections || []).length }), 250);
    this.sub(ROS.rgbDetections.name, ROS.rgbDetections.type, (m) => this.update('rgb', { detections: (m.detections || []).length }), 250);

    // Proposed, may not exist yet
    const pc = ROS.proposed;
    this.sub(pc.computeBattery.name, pc.computeBattery.type, (m) => this.update('compute', { ...this.groups.compute, remaining: m.percentage, cpuTempC: this.groups.compute?.cpuTempC ?? null }), 1000);
    this.sub(pc.cpuTemperature.name, pc.cpuTemperature.type, (m) => this.update('compute', { remaining: this.groups.compute?.remaining ?? null, cpuTempC: m.temperature }), 1000);
  }

  // ---------------------------------------------------------------- message mapping
  onVehicleStatus(m) {
    this.update('status', {
      armed: m.arming_state === 2,
      navState: m.nav_state,
      navStateName: PX4_NAV_STATE[m.nav_state] || `NAV_${m.nav_state}`,
      failsafe: !!m.failsafe,
      preflightOk: m.pre_flight_checks_pass ?? null,
      landed: null, // vehicle_land_detected is not subscribed
      // RC loss is reported in /fmu/out/failsafe_flags (manual_control_signal_lost) on recent PX4,
      // which is not subscribed yet: unknown here, so the checklist shows it as "check on the RC".
      rcOk: typeof m.rc_signal_lost === 'boolean' ? !m.rc_signal_lost : null,
    });
  }

  onGlobalPosition(m) {
    const l = this.local;
    this.update('position', {
      lat: m.lat,
      lon: m.lon,
      altMsl: m.alt,
      altRel: l && Number.isFinite(l.z) ? -l.z : null, // NED: z is down
      heading: l && Number.isFinite(l.heading) ? (deg(l.heading) + 360) % 360 : null,
      groundSpeed: l ? Math.hypot(l.vx || 0, l.vy || 0) : null,
    });
  }

  onBattery(m) {
    this.update('battery', { remaining: m.remaining, voltage: m.voltage_v, warning: BATTERY_WARNING[m.warning] ?? String(m.warning) });
  }

  onMissionState(m) {
    const prev = this.groups.mission?.state;
    const stateName = MISSION_STATE_NAME[m.state] || `STATE_${m.state}`;
    if (prev !== m.state) this.log(m.state === 6 ? 'warn' : 'info', `Mission: ${stateName}${m.detail ? ` (${m.detail})` : ''}`);
    this.update('mission', { state: m.state, stateName, currentWaypoint: m.current_waypoint, totalWaypoints: m.total_waypoints, detail: m.detail });
  }

  onSafetyEvent(m) {
    this.addSafetyEvent({ reason: m.reason, action: m.action, detail: m.detail });
    this.log('error', `Safety event ${SAFETY_REASON_NAME[m.reason] || m.reason} -> ${SAFETY_ACTION_NAME[m.action] || m.action}: ${m.detail}`);
  }

  onTargets(m) {
    const list = m.targets || [];
    for (const t of list) {
      if (!this.knownTargetIds.has(t.id)) {
        this.knownTargetIds.add(t.id);
        this.log('alert', `Target T${t.id} reported (${Math.round((t.confidence || 0) * 100)} % confidence)`);
      }
    }
    this.setTargets(list);
  }

  // ---------------------------------------------------------------- services
  call(spec, request, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      if (!this.ros?.isConnected) return reject(new Error('rosbridge not connected'));
      const srv = new Service({ ros: this.ros, name: spec.name, serviceType: spec.type });
      const timer = setTimeout(() => reject(new Error(`${spec.name}: no answer in ${timeoutMs / 1000} s`)), timeoutMs);
      srv.callService(
        request,
        (res) => {
          clearTimeout(timer);
          resolve(res);
        },
        (err) => {
          clearTimeout(timer);
          reject(new Error(`${spec.name}: ${err}`));
        },
      );
    });
  }

  /** Plan preview from the Pi's survey_planner (PlanSurvey.srv). Returns null to fall back to the local planner. */
  async planSurvey({ area, altitudeM, overlap }) {
    const l = this.local;
    if (!this.link.connected || !l || !Number.isFinite(l.ref_lat) || !area?.length) return null;
    const origin = { lat: l.ref_lat, lon: l.ref_lon };
    try {
      const res = await this.call(ROS.planSurvey, {
        area_latitudes: area.map((p) => p.lat),
        area_longitudes: area.map((p) => p.lon),
        origin_latitude: origin.lat,
        origin_longitude: origin.lon,
        altitude_m: altitudeM,
        overlap,
      }, 3000);
      const waypoints = (res.waypoints?.poses || []).map((p) => fromEnu(origin, { x: p.position.x, y: p.position.y }));
      return { ok: !!res.success, message: res.message, waypoints, lengthM: pathLengthM(waypoints), planner: 'pi' };
    } catch {
      return null;
    }
  }

  async command(cmd, payload = {}) {
    if (cmd === 'rtl' || cmd === 'land') {
      const res = await this.call(ROS.flightCommand, { command: cmd === 'rtl' ? FLIGHT_COMMAND.RETURN : FLIGHT_COMMAND.LAND });
      return { ok: !!res.success, message: `${cmd === 'rtl' ? 'RETURN' : 'LAND'} via /autonomy/flight_command: ${res.message || (res.success ? 'accepted' : 'refused')}` };
    }
    if (cmd === 'start_mission') {
      const { area = [], altitudeM, overlap } = payload;
      const drop = normalizeDrop(payload.drop);
      const preview = await this.planSurvey({ area, altitudeM, overlap });
      this.plan = { area, altitudeM, overlap, drop, waypoints: preview?.waypoints || [] };
      try {
        const res = await this.call(ROS.proposed.startMission, {
          area_latitudes: area.map((p) => p.lat),
          area_longitudes: area.map((p) => p.lon),
          search_altitude_m: altitudeM,
          track_overlap: overlap,
          drop_mode: DROP_MODE_CODE[drop.mode],
          drop_latitude: drop.mode === 'point' ? drop.lat : NaN,
          drop_longitude: drop.mode === 'point' ? drop.lon : NaN,
        });
        return { ok: !!res.success, message: res.message || (res.success ? 'Mission accepted' : 'Mission refused') };
      } catch (e) {
        return { ok: false, message: `${e.message}. /autonomy/start_mission is a PROPOSED service, not in drone_interfaces yet (see README).` };
      }
    }
    return { ok: false, message: `${cmd} is not supported by the rosbridge source` };
  }
}
