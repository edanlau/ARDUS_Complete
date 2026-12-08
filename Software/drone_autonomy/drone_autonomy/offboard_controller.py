"""offboard_controller: The only node that sends commands to PX4.

What it streams, 20 times a second:
    Not in Offboard   offboard_control_mode only: the heartbeat PX4 needs before
                      it will switch to Offboard. No trajectory_setpoint: PX4's
                      own modes (Position, Return, Land) publish to the same
                      internal topic, and ours would fight them. A "hold here"
                      setpoint streamed during Return kept the land detector
                      from ever seeing a landing, so PX4 never disarmed.
    In Offboard       Heartbeat plus the latest /autonomy/setpoint from
                      mission_manager. Until the first one arrives, it holds
                      the position where Offboard began, so Offboard with no
                      mission means hover and nothing jumps.
    Mission went quiet
                      If mission_manager stops sending setpoints during an
                      Offboard session, it stops streaming on purpose. PX4's
                      offboard-loss failsafe (COM_OF_LOSS_T) then flies home.

It does not arm or switch modes on its own: the pilot does that on the RC.
START_OFFBOARD is for automated simulation tests only, and is refused unless
allow_self_arm is true.

Subscribes:
    /fmu/out/vehicle_status_v*          px4_msgs/VehicleStatus (best effort)
    /fmu/out/vehicle_local_position_v*  px4_msgs/VehicleLocalPosition (best effort)
    /autonomy/setpoint                  geometry_msgs/PoseStamped, local ENU, frame "map"
Publishes:
    /fmu/in/offboard_control_mode       px4_msgs/OffboardControlMode
    /fmu/in/trajectory_setpoint         px4_msgs/TrajectorySetpoint
    /fmu/in/vehicle_command_v*          px4_msgs/VehicleCommand
    /autonomy/pose                      geometry_msgs/PoseStamped, local ENU, frame "map"
                                        (orientation holds yaw only)
Services:
    /autonomy/flight_command            drone_interfaces/FlightCommand (server)
Parameters:
    px4_topics.*        PX4 topic names (px4_topics.yaml)
    setpoint_rate_hz    Stream rate, default 20
    setpoint_timeout_s  How long mission_manager may go quiet in Offboard, default 1.0
    allow_self_arm      Allow START_OFFBOARD, default false
"""

from dataclasses import dataclass
import math

from drone_autonomy import frames
from drone_autonomy.px4_io import PX4_IN_QOS, PX4_OUT_QOS, px4_topic
from drone_interfaces.srv import FlightCommand
from geometry_msgs.msg import PoseStamped
from px4_msgs.msg import (OffboardControlMode, TrajectorySetpoint, VehicleCommand,
                          VehicleLocalPosition, VehicleStatus)
import rclpy
from rclpy.clock import Clock, ClockType
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node

NAN = float('nan')

# PX4 custom main mode number for Offboard, used with VEHICLE_CMD_DO_SET_MODE.
PX4_CUSTOM_MAIN_MODE_OFFBOARD = 6.0


@dataclass
class NedTarget:
    """A position setpoint in PX4's NED frame, with heading in radians."""

    x: float
    y: float
    z: float
    heading: float


class OffboardController(Node):
    """The only node that sends commands to PX4."""

    def __init__(self):
        super().__init__('offboard_controller')
        # Durations and timers use the steady clock: it never jumps when the Pi sets its
        # wall clock from the network, which once made a 37 s "silence" out of nothing.
        self.steady = Clock(clock_type=ClockType.STEADY_TIME)

        rate_hz = self.declare_parameter('setpoint_rate_hz', 20.0).value
        self.setpoint_timeout_s = self.declare_parameter('setpoint_timeout_s', 1.0).value
        self.allow_self_arm = self.declare_parameter('allow_self_arm', False).value

        # To PX4
        self.mode_pub = self.create_publisher(
            OffboardControlMode, px4_topic(self, 'offboard_control_mode'), PX4_IN_QOS)
        self.setpoint_pub = self.create_publisher(
            TrajectorySetpoint, px4_topic(self, 'trajectory_setpoint'), PX4_IN_QOS)
        self.command_pub = self.create_publisher(
            VehicleCommand, px4_topic(self, 'vehicle_command'), PX4_IN_QOS)

        # From PX4
        self.create_subscription(
            VehicleStatus, px4_topic(self, 'vehicle_status'), self._on_status, PX4_OUT_QOS)
        self.create_subscription(
            VehicleLocalPosition, px4_topic(self, 'vehicle_local_position'),
            self._on_local_position, PX4_OUT_QOS)

        # ROS side
        self.pose_pub = self.create_publisher(PoseStamped, '/autonomy/pose', 10)
        self.create_subscription(PoseStamped, '/autonomy/setpoint', self._on_mission_setpoint, 10)
        self.create_service(FlightCommand, '/autonomy/flight_command', self._on_flight_command)

        self.local = None  # Latest VehicleLocalPosition
        self.target_system = 1  # PX4's MAVLink system id, updated from vehicle_status
        self.in_offboard = False
        self.armed = False
        self.hold = None  # NedTarget latched when Offboard began
        self.mission_sp = None  # Latest NedTarget from mission_manager
        self.mission_sp_time = None  # When it arrived (steady clock)
        self.mission_active = False  # A mission setpoint arrived during this Offboard session
        self.stream_stopped = False

        self.create_timer(1.0 / rate_hz, self._tick, clock=self.steady)
        self.get_logger().info(f'streaming setpoints at {rate_hz:.0f} Hz')

    # ---- PX4 inputs ------------------------------------------------------------

    def _on_status(self, msg):
        if getattr(msg, 'system_id', 0) > 0:
            self.target_system = msg.system_id
        self.armed = msg.arming_state == VehicleStatus.ARMING_STATE_ARMED
        was_offboard = self.in_offboard
        self.in_offboard = msg.nav_state == VehicleStatus.NAVIGATION_STATE_OFFBOARD

        if self.in_offboard and not was_offboard:
            self.hold = self._current_target()
            self.mission_active = False
            self.stream_stopped = False
            self.get_logger().info(
                'PX4 entered Offboard; holding position until a setpoint arrives')
        elif was_offboard and not self.in_offboard:
            self.get_logger().info(f'PX4 left Offboard (nav_state {msg.nav_state})')

    def _on_local_position(self, msg):
        self.local = msg
        if not (msg.xy_valid and msg.z_valid):
            return
        x, y, z = frames.ned_to_enu(msg.x, msg.y, msg.z)
        yaw = frames.heading_ned_to_yaw_enu(msg.heading)
        pose = PoseStamped()
        pose.header.stamp = self.get_clock().now().to_msg()
        pose.header.frame_id = 'map'
        pose.pose.position.x, pose.pose.position.y, pose.pose.position.z = x, y, z
        q = pose.pose.orientation
        q.x, q.y, q.z, q.w = frames.yaw_to_quaternion(yaw)
        self.pose_pub.publish(pose)

    # ---- mission input ---------------------------------------------------------

    def _on_mission_setpoint(self, msg):
        if msg.header.frame_id not in ('map', ''):
            self.get_logger().warn(
                f'ignoring setpoint in frame "{msg.header.frame_id}"; expected "map"',
                throttle_duration_sec=5.0)
            return
        p, q = msg.pose.position, msg.pose.orientation
        x, y, z = frames.enu_to_ned(p.x, p.y, p.z)
        if q.x == q.y == q.z == q.w == 0.0:
            heading = NAN  # No orientation given: keep the current heading
        else:
            heading = frames.yaw_enu_to_heading_ned(frames.quaternion_to_yaw(q.x, q.y, q.z, q.w))
        self.mission_sp = NedTarget(x, y, z, heading)
        self.mission_sp_time = self.steady.now()
        if self.in_offboard:
            self.mission_active = True

    # ---- the 20 Hz stream ------------------------------------------------------

    def _tick(self):
        if not self._position_valid():
            return  # Nothing sensible to hold yet; PX4 will not allow Offboard anyway

        if not self.in_offboard:
            # Heartbeat only. A setpoint here would reach PX4's internal
            # trajectory_setpoint and fight whatever mode PX4 is flying.
            self._publish_mode()
            return

        target = self._offboard_target()
        if target is None:
            return  # Stream stopped on purpose; PX4's offboard-loss failsafe takes over
        self._publish_mode()
        self._publish_setpoint(target)

    def _publish_mode(self):
        mode = OffboardControlMode()
        mode.timestamp = self._now_us()
        mode.position = True
        mode.velocity = False
        mode.acceleration = False
        mode.attitude = False
        mode.body_rate = False
        self.mode_pub.publish(mode)

    def _publish_setpoint(self, target):
        sp = TrajectorySetpoint()
        sp.timestamp = self._now_us()
        sp.position = [float(target.x), float(target.y), float(target.z)]
        sp.velocity = [NAN, NAN, NAN]  # NaN: not controlled, position only
        sp.acceleration = [NAN, NAN, NAN]
        sp.jerk = [NAN, NAN, NAN]
        sp.yaw = float(target.heading)
        sp.yawspeed = NAN
        self.setpoint_pub.publish(sp)

    def _position_valid(self):
        return self.local is not None and self.local.xy_valid and self.local.z_valid

    def _offboard_target(self):
        """Pick the setpoint to stream while in Offboard, or None to stream nothing."""
        if self.hold is None:  # Offboard began before the first valid position arrived
            self.hold = self._current_target()

        if self._mission_setpoint_fresh():
            target = self.mission_sp
            if math.isnan(target.heading):
                target = NedTarget(target.x, target.y, target.z, self.hold.heading)
            return target

        if not self.mission_active:
            return self.hold

        if not self.stream_stopped:
            self.stream_stopped = True
            self.get_logger().error(
                f'no setpoint from mission_manager for {self.setpoint_timeout_s} s; '
                'stopping the stream so PX4 offboard-loss failsafe takes over')
        return None

    def _mission_setpoint_fresh(self):
        if self.mission_sp_time is None:
            return False
        age = (self.steady.now() - self.mission_sp_time).nanoseconds / 1e9
        return age < self.setpoint_timeout_s

    def _current_target(self):
        loc = self.local
        if loc is None:
            return None
        return NedTarget(loc.x, loc.y, loc.z, loc.heading)

    # ---- commands --------------------------------------------------------------

    def _on_flight_command(self, request, response):
        req = FlightCommand.Request
        cmd = request.command

        if cmd == req.RETURN:
            self._send_command(VehicleCommand.VEHICLE_CMD_NAV_RETURN_TO_LAUNCH)
            response.success, response.message = True, 'Return sent to PX4'
        elif cmd == req.LAND:
            self._send_command(VehicleCommand.VEHICLE_CMD_NAV_LAND)
            response.success, response.message = True, 'Land sent to PX4'
        elif cmd == req.DISARM:
            self._send_command(VehicleCommand.VEHICLE_CMD_COMPONENT_ARM_DISARM, 0.0)
            response.success, response.message = True, 'Disarm sent to PX4'
        elif cmd == req.START_OFFBOARD:
            if not self.allow_self_arm:
                response.success = False
                response.message = ('refused: the pilot arms and switches to Offboard. '
                                    'Set allow_self_arm:=true for automated sim tests only.')
            elif not self._position_valid():
                response.success, response.message = False, 'refused: no valid position yet'
            else:
                self._send_command(VehicleCommand.VEHICLE_CMD_DO_SET_MODE,
                                   1.0, PX4_CUSTOM_MAIN_MODE_OFFBOARD)
                self._send_command(VehicleCommand.VEHICLE_CMD_COMPONENT_ARM_DISARM, 1.0)
                response.success, response.message = True, 'Offboard and arm sent to PX4'
        else:
            response.success, response.message = False, f'unknown command {cmd}'

        log = self.get_logger().info if response.success else self.get_logger().warn
        log(f'flight_command {cmd}: {response.message}')
        return response

    def _send_command(self, command, param1=0.0, param2=0.0):
        msg = VehicleCommand()
        msg.timestamp = self._now_us()
        msg.command = command
        msg.param1 = float(param1)
        msg.param2 = float(param2)
        msg.target_system = self.target_system
        msg.target_component = 1
        msg.source_system = 1
        msg.source_component = 1
        msg.from_external = True
        self.command_pub.publish(msg)

    def _now_us(self):
        return self.get_clock().now().nanoseconds // 1000


def main(args=None):
    rclpy.init(args=args)
    node = OffboardController()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
