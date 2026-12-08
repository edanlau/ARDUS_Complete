"""Decision logic for safety_monitor, with no ROS imports.

The node gives SafetyLogic.step() one SafetyInputs snapshot per tick. It
returns None while everything is fine, or the Event that should send the drone
home. Checks only run while the Pi is flying the mission; the first problem
found is latched and returned on every tick until the mission leaves its
flying states, so a lost message cannot hide it.

Checks, in the order they are tried:
    PX4 link       no message from PX4 for px4_timeout_s
    GPS            position estimate invalid for gps_invalid_s
    Battery        below min_battery_percent for battery_low_s (a short dip
                   under load does not count)
    Distance       farther than max_distance_from_home_m (horizontally) from the
                   mission's home, where mission_manager started the mission
    Height         higher than max_height_above_home_m above the mission's home
    Mission time   longer than max_mission_time_s since takeoff
    Perception     a watched detection topic silent for heartbeat_timeout_s;
                   silence is counted from takeoff at the earliest
"""

from dataclasses import dataclass, field
from enum import IntEnum
import math
from typing import Dict, Optional, Tuple


class Reason(IntEnum):
    """Why the mission must stop. Values match drone_interfaces/msg/SafetyEvent."""

    LOW_BATTERY = 1
    TOO_FAR_FROM_HOME = 2
    MISSION_TIMEOUT = 3
    GPS_INVALID = 4
    PERCEPTION_SILENT = 5
    PX4_LINK_LOST = 6
    TOO_HIGH = 7


@dataclass(frozen=True)
class Event:
    """A reason to end the mission, with a readable explanation."""

    reason: Reason
    detail: str


@dataclass
class SafetyConfig:
    """Limits, from safety.yaml."""

    min_battery_percent: float = 30.0
    battery_low_s: float = 3.0
    max_distance_from_home_m: float = 100.0
    max_height_above_home_m: float = 50.0
    max_mission_time_s: float = 900.0
    gps_invalid_s: float = 1.0
    px4_timeout_s: float = 2.0
    heartbeat_timeout_s: float = 2.0
    heartbeats: Tuple[str, ...] = ()  # Detection topics that must keep publishing

    def validate(self):
        """Raise ValueError if a limit makes no sense."""
        problems = []
        if not 0.0 <= self.min_battery_percent <= 100.0:
            problems.append('min_battery_percent must be between 0 and 100')
        for name in ('battery_low_s', 'max_distance_from_home_m', 'max_height_above_home_m',
                     'max_mission_time_s', 'gps_invalid_s', 'px4_timeout_s',
                     'heartbeat_timeout_s'):
            if getattr(self, name) <= 0.0:
                problems.append(f'{name} must be positive')
        if problems:
            raise ValueError('; '.join(problems))


def distance_from_home(position, home):
    """Return the horizontal distance in metres between two (x, y) points.

    Both must be in the same frame (the node uses local ENU). Returns None if
    either is unknown, which leaves the distance check off for that tick.
    """
    if position is None or home is None:
        return None
    return math.hypot(position[0] - home[0], position[1] - home[1])


def height_above_home(up, home_up):
    """Return how far up is above home_up, in metres (negative below it).

    Both are heights in the same frame (the node uses local ENU z). Returns
    None if either is unknown, which leaves the height check off for that tick.
    """
    if up is None or home_up is None:
        return None
    return up - home_up


@dataclass
class SafetyInputs:
    """Everything the checks need for one tick. Times are seconds on one clock."""

    now: float
    flying: bool  # mission_manager is in TAKEOFF, TRANSIT, SEARCH or INVESTIGATE
    last_px4_s: Optional[float] = None  # When any PX4 message last arrived
    position_valid: Optional[bool] = None
    distance_from_home_m: Optional[float] = None
    height_above_home_m: Optional[float] = None
    battery_percent: Optional[float] = None  # None: unknown, so not checked
    last_heartbeat_s: Dict[str, Optional[float]] = field(default_factory=dict)


class SafetyLogic:
    """The safety checks. Call step() once per tick."""

    def __init__(self, config):
        config.validate()
        self.config = config
        self._reset()

    def step(self, inp):
        """Return the Event that should end the mission, or None."""
        if not inp.flying:
            self._reset()
            return None
        if self.flight_start is None:
            self.flight_start = inp.now
        if self.event is None:
            self.event = self._check(inp)
        return self.event

    def _reset(self):
        self.flight_start = None
        self.event = None
        self.gps_bad_since = None
        self.battery_low_since = None

    def _check(self, inp):
        c, now = self.config, inp.now

        last_px4 = inp.last_px4_s if inp.last_px4_s is not None else self.flight_start
        if now - last_px4 > c.px4_timeout_s:
            return Event(Reason.PX4_LINK_LOST,
                         f'no messages from PX4 for {now - last_px4:.1f} s')

        if inp.position_valid is False:
            if self.gps_bad_since is None:
                self.gps_bad_since = now
            if now - self.gps_bad_since >= c.gps_invalid_s - 1e-9:
                return Event(Reason.GPS_INVALID,
                             f'position estimate invalid for {now - self.gps_bad_since:.1f} s')
        else:
            self.gps_bad_since = None

        low = (inp.battery_percent is not None
               and inp.battery_percent < c.min_battery_percent)
        if low:
            if self.battery_low_since is None:
                self.battery_low_since = now
            if now - self.battery_low_since >= c.battery_low_s - 1e-9:
                return Event(Reason.LOW_BATTERY,
                             f'battery {inp.battery_percent:.0f}% '
                             f'(minimum {c.min_battery_percent:.0f}%)')
        else:
            self.battery_low_since = None

        if (inp.distance_from_home_m is not None
                and inp.distance_from_home_m > c.max_distance_from_home_m):
            return Event(Reason.TOO_FAR_FROM_HOME,
                         f'{inp.distance_from_home_m:.0f} m from home '
                         f'(limit {c.max_distance_from_home_m:.0f} m)')

        if (inp.height_above_home_m is not None
                and inp.height_above_home_m > c.max_height_above_home_m):
            return Event(Reason.TOO_HIGH,
                         f'{inp.height_above_home_m:.0f} m above home '
                         f'(limit {c.max_height_above_home_m:.0f} m)')

        flown = now - self.flight_start
        if flown >= c.max_mission_time_s - 1e-9:
            return Event(Reason.MISSION_TIMEOUT,
                         f'mission time {flown:.0f} s (limit {c.max_mission_time_s:.0f} s)')

        for topic in c.heartbeats:
            last = inp.last_heartbeat_s.get(topic)
            since = self.flight_start if last is None else max(last, self.flight_start)
            if now - since > c.heartbeat_timeout_s:
                return Event(Reason.PERCEPTION_SILENT,
                             f'{topic} silent for {now - since:.1f} s')

        return None
