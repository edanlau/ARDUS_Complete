"""safety_monitor: Raises a safety event that sends the drone home.

A second layer on top of PX4's own failsafes. It catches what PX4 cannot see:
a mission running too long, a battery too low to get home with margin, or a
perception node that has gone silent. It also checks distance, height, GPS and
the PX4 link, mostly so the log says why the drone came home.

Checks run only while mission_manager is flying (TAKEOFF, TRANSIT, SEARCH,
INVESTIGATE). The first problem found is published on /autonomy/safety_event
twice a second until mission_manager leaves those states; mission_manager then
sends Return. All decisions are in safety_logic.SafetyLogic (unit-tested in
test/test_safety_logic.py).

fpga_bridge and thermal_detector publish a detection array every frame, even
an empty one, so silence on those topics means the node or sensor is dead.
Each can be switched off (check_rgb_heartbeat, check_thermal_heartbeat), for
simulation runs without perception and because Gazebo has no thermal camera.

Distance (horizontal) and height are measured from the mission's home: where
mission_manager started the mission, sent in /autonomy/mission_state. Waypoints
are checked against the same limits from the same point. (PX4's local origin, where PX4
first got a position fix, can differ if the drone was moved after power-on.)

Subscribes:
    /fmu/out/vehicle_status_v*          px4_msgs/VehicleStatus (PX4 link only)
    /fmu/out/vehicle_local_position_v*  px4_msgs/VehicleLocalPosition
    /fmu/out/battery_status*            px4_msgs/BatteryStatus
    /autonomy/mission_state             drone_interfaces/MissionState (state and home)
    /perception/rgb/detections          vision_msgs/Detection2DArray (heartbeat)
    /perception/thermal/detections      vision_msgs/Detection2DArray (heartbeat)
Publishes:
    /autonomy/safety_event              drone_interfaces/SafetyEvent
Parameters: safety.yaml, px4_topics.yaml
"""

from drone_autonomy import frames
from drone_autonomy.px4_io import PX4_OUT_QOS, px4_topic
from drone_autonomy.safety_logic import (
    distance_from_home, height_above_home, SafetyConfig, SafetyInputs, SafetyLogic)
from drone_interfaces.msg import MissionState, SafetyEvent
from px4_msgs.msg import BatteryStatus, VehicleLocalPosition, VehicleStatus
import rclpy
from rclpy.clock import Clock, ClockType
from rclpy.executors import ExternalShutdownException
from rclpy.logging import get_logger
from rclpy.node import Node
from vision_msgs.msg import Detection2DArray

TICK_PERIOD_S = 0.5

FLYING_STATES = (MissionState.TAKEOFF, MissionState.TRANSIT,
                 MissionState.SEARCH, MissionState.INVESTIGATE)

# Parameter check_<name>_heartbeat switches each one on or off.
HEARTBEAT_TOPICS = {
    'rgb': '/perception/rgb/detections',
    'thermal': '/perception/thermal/detections',
}


class SafetyMonitor(Node):
    """Raises a safety event that sends the drone home."""

    def __init__(self):
        super().__init__('safety_monitor')
        # Durations and timers use the steady clock: it never jumps when the Pi sets its
        # wall clock from the network, which once made a 37 s "silence" out of nothing.
        self.steady = Clock(clock_type=ClockType.STEADY_TIME)
        self.logic = SafetyLogic(self._load_config())
        c = self.logic.config

        self.create_subscription(
            VehicleStatus, px4_topic(self, 'vehicle_status'), self._on_status, PX4_OUT_QOS)
        self.create_subscription(
            VehicleLocalPosition, px4_topic(self, 'vehicle_local_position'),
            self._on_local_position, PX4_OUT_QOS)
        self.battery_topic = px4_topic(self, 'battery_status')
        self.create_subscription(
            BatteryStatus, self.battery_topic, self._on_battery, PX4_OUT_QOS)
        self.create_subscription(
            MissionState, '/autonomy/mission_state', self._on_mission_state, 10)
        for topic in c.heartbeats:
            self.create_subscription(
                Detection2DArray, topic, lambda _msg, t=topic: self._on_heartbeat(t), 10)

        self.event_pub = self.create_publisher(SafetyEvent, '/autonomy/safety_event', 10)

        # Latest inputs. Callbacks only store; _tick decides.
        self.last_px4_s = None
        self.position_valid = None
        self.position_enu = None  # (east, north) from PX4's local origin, or None
        self.up_m = None  # Height (ENU z) from PX4's local origin, or None
        self.home_enu = None  # (east, north, up) of the mission's home, or None until it starts
        self.battery_percent = None
        self.mission_state = None
        self.last_heartbeat_s = dict.fromkeys(c.heartbeats)

        self.was_flying = False
        self.reported = None  # The event already logged this flight

        self.create_timer(TICK_PERIOD_S, self._tick, clock=self.steady)
        watched = ', '.join(c.heartbeats) or 'none'
        self.get_logger().info(
            f'battery >= {c.min_battery_percent:.0f}%, '
            f'distance <= {c.max_distance_from_home_m:.0f} m, '
            f'height <= {c.max_height_above_home_m:.0f} m, '
            f'mission <= {c.max_mission_time_s:.0f} s, heartbeats: {watched}')

    def _load_config(self):
        p = self.declare_parameter
        heartbeats = tuple(topic for name, topic in HEARTBEAT_TOPICS.items()
                           if p(f'check_{name}_heartbeat', True).value)
        return SafetyConfig(
            min_battery_percent=p('min_battery_percent', 30.0).value,
            battery_low_s=p('battery_low_s', 3.0).value,
            max_distance_from_home_m=p('max_distance_from_home_m', 100.0).value,
            max_height_above_home_m=p('max_height_above_home_m', 50.0).value,
            max_mission_time_s=p('max_mission_time_s', 900.0).value,
            gps_invalid_s=p('gps_invalid_s', 1.0).value,
            px4_timeout_s=p('px4_timeout_s', 2.0).value,
            heartbeat_timeout_s=p('heartbeat_timeout_s', 2.0).value,
            heartbeats=heartbeats,
        )

    # ---- callbacks: store only ---------------------------------------------------

    def _now_s(self):
        return self.steady.now().nanoseconds / 1e9

    def _on_status(self, _msg):
        self.last_px4_s = self._now_s()

    def _on_local_position(self, msg):
        self.last_px4_s = self._now_s()
        self.position_valid = bool(msg.xy_valid and msg.z_valid)
        # PX4 is NED (x = North, z = Down); mission_manager's home is ENU (x = East, z = Up).
        east, north, up = frames.ned_to_enu(msg.x, msg.y, msg.z)
        self.position_enu = (east, north) if msg.xy_valid else None
        self.up_m = up if msg.z_valid else None

    def _on_battery(self, msg):
        self.last_px4_s = self._now_s()
        # remaining is 0..1, or negative when PX4 does not know it.
        self.battery_percent = msg.remaining * 100.0 if msg.remaining >= 0.0 else None

    def _on_mission_state(self, msg):
        self.mission_state = msg.state
        self.home_enu = (msg.home.x, msg.home.y, msg.home.z) if msg.home_set else None

    def _on_heartbeat(self, topic):
        self.last_heartbeat_s[topic] = self._now_s()

    # ---- the 2 Hz check ----------------------------------------------------------

    def _tick(self):
        flying = self.mission_state in FLYING_STATES
        if flying and not self.was_flying:
            self.get_logger().info('mission flying: safety checks active')
        if flying and self.battery_percent is None:
            self.get_logger().warn(
                f'no battery level from {self.battery_topic}, so the battery check is off. '
                'Check the battery_status name in px4_topics.yaml against `ros2 topic list`.',
                throttle_duration_sec=10.0)
        if flying and self.home_enu is None:
            # mission_manager sets home before takeoff, so this means its
            # messages lack it (an older build of drone_interfaces?).
            self.get_logger().warn(
                'flying but no mission home in /autonomy/mission_state, so the distance '
                'and height checks are off', throttle_duration_sec=10.0)
        self.was_flying = flying

        event = self.logic.step(SafetyInputs(
            now=self._now_s(),
            flying=flying,
            last_px4_s=self.last_px4_s,
            position_valid=self.position_valid,
            distance_from_home_m=distance_from_home(self.position_enu, self.home_enu),
            height_above_home_m=height_above_home(
                self.up_m, None if self.home_enu is None else self.home_enu[2]),
            battery_percent=self.battery_percent,
            last_heartbeat_s=dict(self.last_heartbeat_s),
        ))

        if event is None:
            self.reported = None
            return
        if event != self.reported:
            self.get_logger().warn(f'SAFETY: {event.detail}; requesting Return')
            self.reported = event
        self._publish(event)

    def _publish(self, event):
        msg = SafetyEvent()
        msg.header.stamp = self.get_clock().now().to_msg()
        msg.reason = int(event.reason)
        msg.action = SafetyEvent.ACTION_RETURN
        msg.detail = event.detail
        self.event_pub.publish(msg)


def main(args=None):
    rclpy.init(args=args)
    try:
        node = SafetyMonitor()
    except ValueError as e:
        get_logger('safety_monitor').fatal(f'bad safety configuration: {e}')
        rclpy.try_shutdown()
        return 1
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
