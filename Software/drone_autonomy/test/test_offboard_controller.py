"""Tests for what offboard_controller streams to PX4, with no simulator."""

from drone_autonomy.offboard_controller import OffboardController
from px4_msgs.msg import VehicleLocalPosition, VehicleStatus
import pytest
import rclpy


class FakePublisher:
    def __init__(self):
        self.sent = []

    def publish(self, msg):
        self.sent.append(msg)


@pytest.fixture
def node():
    rclpy.init()
    node = OffboardController()
    node.mode_pub = FakePublisher()
    node.setpoint_pub = FakePublisher()
    yield node
    node.destroy_node()
    rclpy.shutdown()


def position(x=1.0, y=2.0, z=-0.05):
    msg = VehicleLocalPosition()
    msg.xy_valid = msg.z_valid = True
    msg.x, msg.y, msg.z = x, y, z
    return msg


def status(nav_state, armed=True):
    msg = VehicleStatus()
    msg.nav_state = nav_state
    msg.arming_state = (VehicleStatus.ARMING_STATE_ARMED if armed
                        else VehicleStatus.ARMING_STATE_DISARMED)
    return msg


@pytest.mark.parametrize('nav_state', [
    VehicleStatus.NAVIGATION_STATE_POSCTL,
    VehicleStatus.NAVIGATION_STATE_AUTO_RTL,
    VehicleStatus.NAVIGATION_STATE_AUTO_LAND,
])
def test_outside_offboard_only_the_heartbeat_is_sent(node, nav_state):
    # A setpoint here would fight PX4's own mode; during Return it kept the
    # land detector from seeing the landing, so PX4 never disarmed.
    node._on_local_position(position())
    node._on_status(status(nav_state))
    for _ in range(10):
        node._tick()
    assert len(node.mode_pub.sent) == 10
    assert node.setpoint_pub.sent == []


def test_entering_offboard_holds_where_the_drone_is(node):
    node._on_local_position(position(x=3.0, y=4.0, z=-5.0))
    node._on_status(status(VehicleStatus.NAVIGATION_STATE_POSCTL))
    node._tick()
    node._on_status(status(VehicleStatus.NAVIGATION_STATE_OFFBOARD))
    node._tick()
    assert len(node.setpoint_pub.sent) == 1
    assert list(node.setpoint_pub.sent[0].position) == [3.0, 4.0, -5.0]


def test_leaving_offboard_stops_the_setpoints(node):
    node._on_local_position(position())
    node._on_status(status(VehicleStatus.NAVIGATION_STATE_OFFBOARD))
    node._tick()
    node._on_status(status(VehicleStatus.NAVIGATION_STATE_AUTO_RTL))
    node._tick()
    node._tick()
    assert len(node.setpoint_pub.sent) == 1
    assert len(node.mode_pub.sent) == 3


def test_nothing_is_sent_without_a_valid_position(node):
    node._on_status(status(VehicleStatus.NAVIGATION_STATE_POSCTL))
    node._tick()
    assert node.mode_pub.sent == [] and node.setpoint_pub.sent == []
