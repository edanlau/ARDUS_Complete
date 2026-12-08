"""Conversions between ROS (ENU / FLU) and PX4 (NED / FRD) frames.

ROS local frame, ENU:  x = East,  y = North, z = Up.
PX4 local frame, NED:  x = North, y = East,  z = Down.

Yaw in ENU is measured from East, counter-clockwise.
Heading in NED is measured from North, clockwise.

Pure Python with no ROS imports, so it can be unit-tested anywhere.
"""

import math


def enu_to_ned(x, y, z):
    """Convert an ENU position (east, north, up) to NED (north, east, down)."""
    return y, x, -z


def ned_to_enu(x, y, z):
    """Convert a NED position (north, east, down) to ENU (east, north, up)."""
    return y, x, -z


def wrap_angle(a):
    """Wrap an angle in radians to (-pi, pi]."""
    a = math.fmod(a + math.pi, 2.0 * math.pi)
    if a <= 0.0:
        a += 2.0 * math.pi
    return a - math.pi


def yaw_enu_to_heading_ned(yaw):
    """Convert ENU yaw (from East, CCW) to NED heading (from North, CW)."""
    return wrap_angle(math.pi / 2.0 - yaw)


def heading_ned_to_yaw_enu(heading):
    """Convert NED heading (from North, CW) to ENU yaw (from East, CCW)."""
    return wrap_angle(math.pi / 2.0 - heading)


def yaw_to_quaternion(yaw):
    """Return (x, y, z, w) for a rotation of yaw radians about the z axis."""
    return 0.0, 0.0, math.sin(yaw / 2.0), math.cos(yaw / 2.0)


def quaternion_to_yaw(x, y, z, w):
    """Return the yaw (rotation about z) of a quaternion, in radians."""
    return math.atan2(2.0 * (w * z + x * y), 1.0 - 2.0 * (y * y + z * z))
