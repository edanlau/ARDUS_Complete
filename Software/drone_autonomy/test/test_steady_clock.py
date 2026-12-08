"""The nodes time their checks with the steady clock, not the wall clock.

On 2026-12-03 the Pi set its wall clock from the network ~1 min after boot, during a
hover. The nodes measured "time since PX4's last message" on the wall clock, saw a
37 s jump as silence, and sent the drone home. A jump backwards would be worse: real
silence, and the 20 Hz setpoint stream itself, could stall for as long as the jump.
"""

import time

from drone_autonomy.mission_manager import MissionManager
from drone_autonomy.offboard_controller import OffboardController
from drone_autonomy.safety_monitor import SafetyMonitor
from geometry_msgs.msg import PoseStamped
import pytest
import rclpy
from rclpy.clock import ClockType


@pytest.fixture
def ros():
    rclpy.init()
    yield
    rclpy.shutdown()


@pytest.mark.parametrize('node_class', [SafetyMonitor, MissionManager, OffboardController])
def test_timers_run_on_the_steady_clock(ros, node_class):
    node = node_class()
    try:
        assert node.timers, 'node has no timer'
        for timer in node.timers:
            assert timer.clock.clock_type == ClockType.STEADY_TIME
        assert node.steady.clock_type == ClockType.STEADY_TIME
    finally:
        node.destroy_node()


def test_safety_monitor_measures_time_on_the_steady_clock(ros):
    node = SafetyMonitor()
    try:
        # The steady clock is the OS monotonic clock, which a wall-clock change never moves.
        assert abs(node._now_s() - time.monotonic()) < 1.0
        node._on_status(None)
        assert abs(node.last_px4_s - time.monotonic()) < 1.0
    finally:
        node.destroy_node()


def test_setpoint_and_pose_ages_use_the_steady_clock(ros):
    oc, mm = OffboardController(), MissionManager()
    try:
        oc.mission_sp_time = oc.steady.now()
        assert oc._mission_setpoint_fresh()
        assert oc.mission_sp_time.clock_type == ClockType.STEADY_TIME

        pose = PoseStamped()
        pose.pose.orientation.w = 1.0
        mm._on_pose(pose)
        assert mm.pose_time.clock_type == ClockType.STEADY_TIME
        assert mm._fresh_pose() is not None
    finally:
        oc.destroy_node()
        mm.destroy_node()
