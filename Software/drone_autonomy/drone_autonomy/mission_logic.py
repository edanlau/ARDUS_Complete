"""Decision logic for mission_manager, with no ROS imports.

The node gives MissionLogic.step() one Inputs snapshot per tick and does what
the returned Output says. Every decision lives here, so it can be unit-tested
with fake inputs and no simulator.

Waypoint version: IDLE -> TAKEOFF -> TRANSIT (waypoint 1) -> SEARCH (the rest)
-> RETURN -> COMPLETE. PLAN and INVESTIGATE come later with survey_planner and
perception.
"""

from dataclasses import dataclass, replace
from enum import IntEnum
import math
from typing import List, Optional, Tuple


class State(IntEnum):
    """Mission states. Values match the constants in drone_interfaces/msg/MissionState."""

    IDLE = 0
    PLAN = 1
    TAKEOFF = 2
    TRANSIT = 3
    SEARCH = 4
    INVESTIGATE = 5
    RETURN = 6
    COMPLETE = 7
    PILOT = 8


# States in which the Pi is flying the drone. Pilot takeover and safety events
# are only checked here: in RETURN, PX4 leaves Offboard by design.
PI_FLYING = (State.TAKEOFF, State.TRANSIT, State.SEARCH)

# A leg shorter than this sideways is treated as straight up or down, and does
# not set a heading (its direction would be noise).
MIN_LEG_FOR_HEADING_M = 0.5


@dataclass
class Pose:
    """A position (m) and yaw (rad) in the local ENU frame."""

    x: float
    y: float
    z: float
    yaw: float = 0.0


@dataclass
class Inputs:
    """Everything the logic needs for one tick. None means not received yet."""

    pose: Optional[Pose] = None
    in_offboard: Optional[bool] = None
    armed: Optional[bool] = None
    landed: Optional[bool] = None
    safety_event: Optional[str] = None  # Reason text once safety_monitor raises one


@dataclass
class Output:
    """What the node must do this tick."""

    setpoint: Optional[Pose] = None  # None: publish no setpoint
    command: Optional[str] = None  # 'RETURN' or 'DISARM': send that command now


@dataclass
class Config:
    """Mission settings, from mission*.yaml and safety.yaml."""

    waypoints: List[Tuple[float, float, float]]  # Metres from home, ENU, z above home
    takeoff_altitude_m: float = 5.0
    climb_rate_m_s: float = 1.0
    cruise_speed_m_s: float = 5.0
    acceptance_radius_m: float = 1.0
    waypoint_hold_s: float = 0.0
    max_distance_from_home_m: float = 100.0
    max_height_above_home_m: float = 50.0
    min_altitude_m: float = 2.0
    takeoff_tolerance_m: float = 0.5
    landed_disarm_s: float = 5.0  # Backup: disarm if still armed this long after landing
    tick_period_s: float = 0.1
    # True: after takeoff, turn to face along the first leg and keep that heading
    # for the rest of the flight. False: keep the heading the drone had at takeoff.
    face_first_leg: bool = True
    # True: turn the whole pattern about home so its first leg points where the
    # drone faced at takeoff (the rest keeps its shape, e.g. rows that stepped
    # North of an East first row step to the left). False: waypoints are
    # compass directions (x = East, y = North).
    align_with_takeoff_heading: bool = False

    def validate(self):
        """Raise ValueError if the mission is unsafe or malformed."""
        problems = []
        if not self.waypoints:
            problems.append('no waypoints')
        for i, (x, y, z) in enumerate(self.waypoints, start=1):
            if math.hypot(x, y) > self.max_distance_from_home_m:
                problems.append(f'waypoint {i} is {math.hypot(x, y):.0f} m from home '
                                f'(limit {self.max_distance_from_home_m:.0f} m)')
            if z < self.min_altitude_m:
                problems.append(f'waypoint {i} is {z} m up (minimum {self.min_altitude_m} m)')
            if z > self.max_height_above_home_m:
                problems.append(f'waypoint {i} is {z} m up '
                                f'(limit {self.max_height_above_home_m} m)')
        if self.takeoff_altitude_m < self.min_altitude_m:
            problems.append(f'takeoff altitude {self.takeoff_altitude_m} m is below '
                            f'the minimum {self.min_altitude_m} m')
        if self.takeoff_altitude_m > self.max_height_above_home_m:
            problems.append(f'takeoff altitude {self.takeoff_altitude_m} m is above '
                            f'the limit {self.max_height_above_home_m} m')
        for name in ('climb_rate_m_s', 'cruise_speed_m_s', 'acceptance_radius_m',
                     'landed_disarm_s', 'tick_period_s'):
            if getattr(self, name) <= 0.0:
                problems.append(f'{name} must be positive')
        if problems:
            raise ValueError('; '.join(problems))


def wrap_angle(a):
    """Return angle a (radians) in the range -pi..pi."""
    return math.atan2(math.sin(a), math.cos(a))


def compass_bearing(enu_yaw):
    """Return the compass bearing in degrees (0 = North, 90 = East) of an ENU yaw."""
    return (90.0 - math.degrees(enu_yaw)) % 360.0


def distance(a, b):
    """Return the straight-line distance between two Poses."""
    return math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2)


class MissionLogic:
    """The mission state machine. Call step() once per tick."""

    def __init__(self, config):
        config.validate()
        self.config = config
        self.state = State.IDLE
        self.detail = 'starting'
        self.home = None  # Pose where the drone was when the mission started
        self.rotation = 0.0  # Radians the pattern is turned about home (align option)
        self.carrot = None  # The setpoint, moved toward the goal a little each tick
        self.wp = 0  # Index of the waypoint being flown to
        self.arrived_for = None  # Seconds spent at the current waypoint, or None
        self.landed_for = None  # Seconds on the ground but still armed in RETURN, or None
        self.disarm_sent = False

    @property
    def total_waypoints(self):
        return len(self.config.waypoints)

    def step(self, inp):
        """Advance the state machine by one tick and return what to do."""
        if self.state in PI_FLYING:
            if not inp.in_offboard:
                return self._enter(State.PILOT, 'PX4 left Offboard (pilot takeover or a PX4 '
                                                'failsafe); the Pi is hands off')
            if inp.safety_event:
                return self._enter(State.RETURN, 'safety: ' + inp.safety_event)

        if self.state == State.IDLE:
            return self._idle(inp)
        if self.state == State.TAKEOFF:
            return self._takeoff(inp)
        if self.state in (State.TRANSIT, State.SEARCH):
            return self._fly(inp)
        if self.state == State.RETURN:
            return self._return(inp)
        return Output()  # COMPLETE and PILOT: nothing more to do until restart

    # ---- one method per state -------------------------------------------------

    def _idle(self, inp):
        missing = [name for name, value in (('pose', inp.pose),
                                            ('PX4 status', inp.in_offboard),
                                            ('land detector', inp.landed))
                   if value is None]
        if missing:
            self.detail = 'waiting for ' + ', '.join(missing)
            return Output()
        if not (inp.in_offboard and inp.armed):
            self.detail = 'ready: arm and switch to Offboard to start'
            return Output()
        if not inp.landed:
            # Offboard while already flying: never start a mission mid-air.
            self.detail = 'refusing to start: not on the ground'
            return Output()

        self.home = replace(inp.pose)
        self.carrot = replace(inp.pose)
        detail = f'climbing to {self.config.takeoff_altitude_m} m'
        first = self._first_leg_angle()
        if self.config.align_with_takeoff_heading and first is not None:
            self.rotation = self.home.yaw - first
            # Compass bearing, so the pilot can check it against the field.
            detail += f'; first leg toward {compass_bearing(self.home.yaw):03.0f} deg'
        self._enter(State.TAKEOFF, detail)
        return self._takeoff(inp)

    def _takeoff(self, inp):
        goal = Pose(self.home.x, self.home.y,
                    self.home.z + self.config.takeoff_altitude_m, self.home.yaw)
        self._move_carrot(goal, self.config.climb_rate_m_s)
        if inp.pose is not None and inp.pose.z >= goal.z - self.config.takeoff_tolerance_m:
            self.wp = 0
            self.arrived_for = None
            self._enter(State.TRANSIT, self._leg_detail())
        return Output(setpoint=replace(self.carrot))

    def _fly(self, inp):
        goal = self._goal(self.wp)
        self._move_carrot(goal, self.config.cruise_speed_m_s)

        if self.arrived_for is None:
            close = inp.pose is not None and (
                distance(inp.pose, goal) <= self.config.acceptance_radius_m)
            if close:
                self.arrived_for = 0.0
        else:
            self.arrived_for += self.config.tick_period_s

        # The small margin stops float rounding (0.1 added ten times is 0.9999...) from
        # adding a tick.
        if (self.arrived_for is not None
                and self.arrived_for >= self.config.waypoint_hold_s - 1e-9):
            self.wp += 1
            self.arrived_for = None
            if self.wp >= self.total_waypoints:
                return self._enter(State.RETURN, 'all waypoints done')
            self._enter(State.SEARCH, self._leg_detail())
        return Output(setpoint=replace(self.carrot))

    def _return(self, inp):
        if inp.landed and inp.armed is False:
            self._enter(State.COMPLETE, 'landed and disarmed')
            return Output()

        if not inp.landed:
            self.landed_for = None  # Still flying home, or the land detector changed its mind
            return Output()

        # On the ground but still armed. PX4 normally disarms on its own after
        # COM_DISARM_LAND seconds; if it has not, send one disarm as a backup.
        if self.landed_for is None:
            self.landed_for = 0.0
        else:
            self.landed_for += self.config.tick_period_s
        if (not self.disarm_sent
                and self.landed_for >= self.config.landed_disarm_s - 1e-9):
            self.disarm_sent = True
            self.detail = (f'landed {self.config.landed_disarm_s:.0f} s ago but PX4 has not '
                           'disarmed; sending disarm (check COM_DISARM_LAND)')
            return Output(command='DISARM')
        return Output()

    # ---- helpers ---------------------------------------------------------------

    def _enter(self, state, detail):
        """Change state. One-time actions belong here so they happen exactly once."""
        self.state = state
        self.detail = detail
        if state == State.RETURN:
            return Output(command='RETURN')
        return Output()

    def _goal(self, index):
        x, y, z = self.config.waypoints[index]
        c, s = math.cos(self.rotation), math.sin(self.rotation)
        return Pose(self.home.x + c * x - s * y, self.home.y + s * x + c * y,
                    self.home.z + z, self._heading())

    def _first_leg_angle(self):
        """Return the ENU direction of the first leg that moves sideways, or None.

        Legs start above home, where the takeoff ends; a straight climb does not count.
        """
        points = [(0.0, 0.0)] + [(x, y) for x, y, _ in self.config.waypoints]
        for (x0, y0), (x1, y1) in zip(points, points[1:]):
            if math.hypot(x1 - x0, y1 - y0) >= MIN_LEG_FOR_HEADING_M:
                return math.atan2(y1 - y0, x1 - x0)  # ENU yaw: 0 = East, counter-clockwise
        return None

    def _heading(self):
        """Return the yaw to hold for the whole flight after takeoff.

        With face_first_leg, along the first sideways leg (as turned by the
        align option). Otherwise, or if no leg moves sideways, the takeoff heading.
        """
        first = self._first_leg_angle()
        if self.config.face_first_leg and first is not None:
            return wrap_angle(first + self.rotation)
        return self.home.yaw

    def _move_carrot(self, goal, speed):
        """Move the setpoint toward goal by at most speed * tick, to limit speed."""
        step = speed * self.config.tick_period_s
        gap = distance(self.carrot, goal)
        if gap <= step:
            self.carrot = replace(goal)
        else:
            f = step / gap
            self.carrot = Pose(self.carrot.x + f * (goal.x - self.carrot.x),
                               self.carrot.y + f * (goal.y - self.carrot.y),
                               self.carrot.z + f * (goal.z - self.carrot.z),
                               goal.yaw)

    def _leg_detail(self):
        return f'to waypoint {self.wp + 1} of {self.total_waypoints}'
