"""Tests for the ENU <-> NED conversions."""

import math

from drone_autonomy import frames
import pytest


def test_up_in_enu_is_negative_z_in_ned():
    assert frames.enu_to_ned(0.0, 0.0, 5.0) == (0.0, 0.0, -5.0)


def test_east_and_north_swap():
    # 10 m east, 3 m north in ENU is 3 m north, 10 m east in NED.
    assert frames.enu_to_ned(10.0, 3.0, 0.0) == (3.0, 10.0, -0.0)


def test_position_round_trip():
    assert frames.ned_to_enu(*frames.enu_to_ned(1.5, -2.0, 7.0)) == (1.5, -2.0, 7.0)


@pytest.mark.parametrize('yaw_enu, heading_ned', [
    (0.0, math.pi / 2),           # Facing east
    (math.pi / 2, 0.0),           # Facing north
    (math.pi, -math.pi / 2),      # Facing west
    (-math.pi / 2, math.pi),      # Facing south
])
def test_yaw_heading(yaw_enu, heading_ned):
    assert frames.yaw_enu_to_heading_ned(yaw_enu) == pytest.approx(heading_ned)
    assert frames.wrap_angle(frames.heading_ned_to_yaw_enu(heading_ned)) == pytest.approx(
        frames.wrap_angle(yaw_enu))


@pytest.mark.parametrize('yaw', [0.0, 0.5, -1.2, math.pi - 0.01, -math.pi + 0.01])
def test_quaternion_round_trip(yaw):
    assert frames.quaternion_to_yaw(*frames.yaw_to_quaternion(yaw)) == pytest.approx(yaw)


@pytest.mark.parametrize('angle, wrapped', [
    (0.0, 0.0), (math.pi, math.pi), (-math.pi, math.pi), (3 * math.pi, math.pi),
    (2 * math.pi + 0.1, 0.1), (-0.1, -0.1),
])
def test_wrap_angle(angle, wrapped):
    assert frames.wrap_angle(angle) == pytest.approx(wrapped)
