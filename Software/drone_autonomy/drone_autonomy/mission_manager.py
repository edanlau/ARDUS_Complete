"""mission_manager: State machine for the whole flight.

Waypoint version (no survey or perception yet):

    IDLE -> TAKEOFF -> TRANSIT (waypoint 1) -> SEARCH (the rest) -> RETURN -> COMPLETE

How a flight starts: the pilot arms in Position mode, then flips to Offboard.
While the drone is armed, in Offboard and on the ground, IDLE records home and
starts the takeoff. The order does not matter. In simulation, type
`commander mode offboard` then `commander arm` in the PX4 console.

While the Pi is flying (TAKEOFF, TRANSIT, SEARCH):
    PX4 leaves Offboard   -> PILOT: the pilot took over, or a PX4 failsafe did.
                             Stop sending setpoints either way.
    safety event          -> RETURN

All decisions live in mission_logic.MissionLogic, which has no ROS imports and
is unit-tested in test/test_mission_logic.py. This node only gathers inputs,
runs one step every tick, and carries out the result.

Subscribes:
    /autonomy/pose                      geometry_msgs/PoseStamped
    /autonomy/safety_event              drone_interfaces/SafetyEvent
    /fmu/out/vehicle_status_v*          px4_msgs/VehicleStatus (read only)
    /fmu/out/vehicle_land_detected      px4_msgs/VehicleLandDetected (read only)
Publishes:
    /autonomy/setpoint                  geometry_msgs/PoseStamped, local ENU, frame "map"
    /autonomy/mission_state             drone_interfaces/MissionState (with home, once set)
Service clients:
    /autonomy/flight_command            drone_interfaces/FlightCommand
Parameters: mission*.yaml, safety.yaml (max_distance_from_home_m, max_height_above_home_m),
            px4_topics.yaml
"""

from drone_autonomy import frames
from drone_autonomy.mission_logic import Config, Inputs, MissionLogic, Pose
from drone_autonomy.px4_io import PX4_OUT_QOS, px4_topic
from drone_interfaces.msg import MissionState, SafetyEvent
from drone_interfaces.srv import FlightCommand
from geometry_msgs.msg import PoseStamped
from px4_msgs.msg import VehicleLandDetected, VehicleStatus
import rclpy
from rclpy.clock import Clock, ClockType
from rclpy.executors import ExternalShutdownException
from rclpy.logging import get_logger
from rclpy.node import Node

POSE_TIMEOUT_S = 0.5  # Older than this, the pose counts as missing


class MissionManager(Node):
    """State machine for the whole flight."""

    def __init__(self):
        super().__init__('mission_manager')
        # Durations and timers use the steady clock: it never jumps when the Pi sets its
        # wall clock from the network, which once made a 37 s "silence" out of nothing.
        self.steady = Clock(clock_type=ClockType.STEADY_TIME)
        self.logic = MissionLogic(self._load_config())
        self.get_logger().info(
            f'mission loaded: {self.logic.total_waypoints} waypoints, '
            f'takeoff to {self.logic.config.takeoff_altitude_m} m')

        self.create_subscription(PoseStamped, '/autonomy/pose', self._on_pose, 10)
        self.create_subscription(SafetyEvent, '/autonomy/safety_event', self._on_safety, 10)
        self.create_subscription(
            VehicleStatus, px4_topic(self, 'vehicle_status'), self._on_status, PX4_OUT_QOS)
        self.create_subscription(
            VehicleLandDetected, px4_topic(self, 'vehicle_land_detected'),
            self._on_land_detected, PX4_OUT_QOS)

        self.setpoint_pub = self.create_publisher(PoseStamped, '/autonomy/setpoint', 10)
        self.state_pub = self.create_publisher(MissionState, '/autonomy/mission_state', 10)
        self.flight_client = self.create_client(FlightCommand, '/autonomy/flight_command')

        # Latest inputs. Callbacks only store; _tick decides.
        self.pose = None
        self.pose_time = None
        self.in_offboard = None
        self.armed = None
        self.landed = None
        self.safety_event = None

        self.last_state = self.logic.state
        self.create_timer(self.logic.config.tick_period_s, self._tick, clock=self.steady)

    def _load_config(self):
        p = self.declare_parameter
        flat = list(p('waypoints_enu', [0.0, 0.0, 5.0]).value)
        if len(flat) % 3 != 0:
            raise ValueError(f'waypoints_enu has {len(flat)} numbers; it needs x, y, z triples')
        return Config(
            waypoints=[tuple(flat[i:i + 3]) for i in range(0, len(flat), 3)],
            takeoff_altitude_m=p('takeoff_altitude_m', 5.0).value,
            climb_rate_m_s=p('climb_rate_m_s', 1.0).value,
            cruise_speed_m_s=p('cruise_speed_m_s', 5.0).value,
            acceptance_radius_m=p('acceptance_radius_m', 1.0).value,
            waypoint_hold_s=p('waypoint_hold_s', 0.0).value,
            max_distance_from_home_m=p('max_distance_from_home_m', 100.0).value,
            max_height_above_home_m=p('max_height_above_home_m', 50.0).value,
            landed_disarm_s=p('landed_disarm_s', 5.0).value,
            tick_period_s=p('tick_period_s', 0.1).value,
            face_first_leg=p('face_first_leg', True).value,
            align_with_takeoff_heading=p('align_with_takeoff_heading', False).value,
        )

    # ---- callbacks: store only ---------------------------------------------------

    def _on_pose(self, msg):
        p, q = msg.pose.position, msg.pose.orientation
        self.pose = Pose(p.x, p.y, p.z, frames.quaternion_to_yaw(q.x, q.y, q.z, q.w))
        self.pose_time = self.steady.now()

    def _on_status(self, msg):
        self.in_offboard = msg.nav_state == VehicleStatus.NAVIGATION_STATE_OFFBOARD
        self.armed = msg.arming_state == VehicleStatus.ARMING_STATE_ARMED

    def _on_land_detected(self, msg):
        self.landed = bool(msg.landed)

    def _on_safety(self, msg):
        if self.safety_event is None:
            self.safety_event = msg.detail or f'reason {msg.reason}'
            self.get_logger().warn(f'safety event: {self.safety_event}')

    # ---- the 10 Hz decision ------------------------------------------------------

    def _tick(self):
        out = self.logic.step(Inputs(
            pose=self._fresh_pose(),
            in_offboard=self.in_offboard,
            armed=self.armed,
            landed=self.landed,
            safety_event=self.safety_event,
        ))

        if out.setpoint is not None:
            self._publish_setpoint(out.setpoint)
        if out.command == 'RETURN':
            self._send_flight_command(FlightCommand.Request.RETURN)
        elif out.command == 'DISARM':
            self.get_logger().warn(self.logic.detail)
            self._send_flight_command(FlightCommand.Request.DISARM)

        if self.logic.state != self.last_state:
            self.get_logger().info(
                f'{self.last_state.name} -> {self.logic.state.name}: {self.logic.detail}')
            self.last_state = self.logic.state
        self._publish_state()

    def _fresh_pose(self):
        if self.pose_time is None:
            return None
        age = (self.steady.now() - self.pose_time).nanoseconds / 1e9
        return self.pose if age < POSE_TIMEOUT_S else None

    def _publish_setpoint(self, sp):
        msg = PoseStamped()
        msg.header.stamp = self.get_clock().now().to_msg()
        msg.header.frame_id = 'map'
        msg.pose.position.x, msg.pose.position.y, msg.pose.position.z = sp.x, sp.y, sp.z
        q = msg.pose.orientation
        q.x, q.y, q.z, q.w = frames.yaw_to_quaternion(sp.yaw)
        self.setpoint_pub.publish(msg)

    def _publish_state(self):
        msg = MissionState()
        msg.header.stamp = self.get_clock().now().to_msg()
        msg.state = int(self.logic.state)
        msg.state_name = self.logic.state.name
        msg.current_waypoint = self.logic.wp
        msg.total_waypoints = self.logic.total_waypoints
        msg.detail = self.logic.detail
        home = self.logic.home
        if home is not None:
            msg.home_set = True
            msg.home.x, msg.home.y, msg.home.z = home.x, home.y, home.z
        self.state_pub.publish(msg)

    def _send_flight_command(self, command):
        # Never wait for the reply here: blocking inside a timer freezes the node.
        if not self.flight_client.service_is_ready():
            self.get_logger().error(
                'flight_command service not available. With no setpoints coming, '
                'PX4 offboard-loss failsafe will take over.')
            return
        request = FlightCommand.Request()
        request.command = command
        future = self.flight_client.call_async(request)
        future.add_done_callback(self._on_command_reply)

    def _on_command_reply(self, future):
        try:
            reply = future.result()
        except Exception as e:  # Any failure is logged the same way
            self.get_logger().error(f'flight_command failed: {e}')
            return
        log = self.get_logger().info if reply.success else self.get_logger().error
        log(f'flight_command: {reply.message}')


def main(args=None):
    rclpy.init(args=args)
    try:
        node = MissionManager()
    except ValueError as e:
        get_logger('mission_manager').fatal(f'bad mission configuration: {e}')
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
