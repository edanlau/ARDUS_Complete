"""Tests for the mission state machine, with no ROS and no simulator."""

import math

from drone_autonomy.mission_logic import Config, Inputs, MissionLogic, Pose, State
import pytest

HOME = Pose(100.0, 50.0, 0.0, 0.3)
SQUARE = [(0.0, 0.0, 5.0), (10.0, 0.0, 5.0), (10.0, 10.0, 5.0)]


def make(waypoints=SQUARE, **kwargs):
    return MissionLogic(Config(waypoints=list(waypoints), **kwargs))


def ready(pose=HOME, **overrides):
    """Return inputs for a drone armed, in Offboard and on the ground."""
    values = {'pose': pose, 'in_offboard': True, 'armed': True, 'landed': True}
    values.update(overrides)
    return Inputs(**values)


def fly(logic, pose, ticks, **overrides):
    """Run ticks with a perfect drone that sits exactly on each setpoint."""
    outputs = []
    for _ in range(ticks):
        out = logic.step(ready(pose=pose, landed=False, **overrides))
        outputs.append(out)
        if out.setpoint is not None:
            pose = out.setpoint
    return pose, outputs


# ---- starting --------------------------------------------------------------------

def test_idle_says_what_it_is_waiting_for():
    logic = make()
    out = logic.step(Inputs())
    assert logic.state == State.IDLE
    assert out.setpoint is None and out.command is None
    assert 'pose' in logic.detail and 'land detector' in logic.detail


def test_idle_waits_for_pilot_to_arm_and_switch():
    logic = make()
    for inputs in (ready(armed=False), ready(in_offboard=False)):
        assert logic.step(inputs).setpoint is None
        assert logic.state == State.IDLE
    assert logic.detail.startswith('ready')


def test_never_starts_in_the_air():
    logic = make()
    logic.step(ready(landed=False))
    assert logic.state == State.IDLE
    assert 'not on the ground' in logic.detail


def test_start_records_home_and_begins_takeoff():
    logic = make()
    out = logic.step(ready())
    assert logic.state == State.TAKEOFF
    assert logic.home == HOME
    assert (out.setpoint.x, out.setpoint.y) == (HOME.x, HOME.y)
    assert out.setpoint.yaw == HOME.yaw


# ---- takeoff and waypoints ---------------------------------------------------------

def test_takeoff_climbs_at_the_climb_rate():
    logic = make(climb_rate_m_s=1.0, tick_period_s=0.1)
    heights = [logic.step(ready(landed=bool(i == 0))).setpoint.z for i in range(5)]
    assert heights == pytest.approx([0.1, 0.2, 0.3, 0.4, 0.5])


def test_takeoff_ends_near_altitude_then_transit():
    logic = make(takeoff_altitude_m=5.0)
    logic.step(ready())
    logic.step(ready(pose=Pose(HOME.x, HOME.y, 4.6), landed=False))
    assert logic.state == State.TRANSIT
    assert logic.wp == 0


def test_waypoints_are_relative_to_home():
    logic = make(waypoints=[(10.0, 0.0, 5.0)], face_first_leg=False)
    logic.step(ready())
    assert logic._goal(0) == Pose(HOME.x + 10.0, HOME.y, HOME.z + 5.0, HOME.yaw)


# ---- heading -----------------------------------------------------------------------

EAST, NORTH = 0.0, math.pi / 2  # ENU yaw


def test_faces_the_first_leg_for_the_whole_flight():
    # A lawnmower: up, East, North, West. Every waypoint keeps the first leg's East.
    logic = make(waypoints=[(0.0, 0.0, 5.0), (10.0, 0.0, 5.0), (10.0, 5.0, 5.0),
                            (0.0, 5.0, 5.0), (0.0, 5.0, 8.0)])
    logic.step(ready())
    assert [logic._goal(i).yaw for i in range(5)] == pytest.approx([EAST] * 5)


def test_first_leg_heading_follows_the_mission():
    logic = make(waypoints=[(0.0, 0.0, 5.0), (0.0, 10.0, 5.0), (10.0, 10.0, 5.0)])
    logic.step(ready())
    assert [logic._goal(i).yaw for i in range(3)] == pytest.approx([NORTH] * 3)


def test_takeoff_heading_kept_when_switched_off():
    logic = make(waypoints=[(10.0, 0.0, 5.0), (10.0, 5.0, 5.0)], face_first_leg=False)
    logic.step(ready())
    assert [logic._goal(i).yaw for i in range(2)] == [HOME.yaw, HOME.yaw]


def test_takeoff_keeps_the_ground_heading_then_turns():
    logic = make(waypoints=[(10.0, 0.0, 5.0), (10.0, 5.0, 5.0)])
    climbing = logic.step(ready())
    assert climbing.setpoint.yaw == HOME.yaw
    above_home = Pose(HOME.x, HOME.y, HOME.z + 5.0, HOME.yaw)
    logic.step(ready(pose=above_home, landed=False))  # Takeoff done -> TRANSIT
    flying = logic.step(ready(pose=above_home, landed=False))
    assert flying.setpoint.yaw == pytest.approx(EAST)


# ---- align_with_takeoff_heading -----------------------------------------------------

ROWS = [(0.0, 0.0, 5.0), (10.0, 0.0, 5.0), (10.0, 5.0, 5.0)]  # East, then a step North


def started(yaw, **kwargs):
    logic = make(waypoints=ROWS, **kwargs)
    logic.step(ready(pose=Pose(HOME.x, HOME.y, HOME.z, yaw)))
    return logic


def offset(logic, index):
    goal = logic._goal(index)
    return (goal.x - HOME.x, goal.y - HOME.y)


def test_pattern_turns_so_the_first_leg_points_where_the_drone_faces():
    logic = started(NORTH, align_with_takeoff_heading=True)
    # East row becomes a North row; the step North (to the left) becomes a step West.
    assert offset(logic, 1) == pytest.approx((0.0, 10.0))
    assert offset(logic, 2) == pytest.approx((-5.0, 10.0))
    # Already facing along the first leg: no turn after takeoff.
    assert [logic._goal(i).yaw for i in range(3)] == pytest.approx([NORTH] * 3)


def test_turned_pattern_keeps_its_size_and_height():
    logic = started(1.0, align_with_takeoff_heading=True)
    for i, (x, y, z) in enumerate(ROWS):
        dx, dy = offset(logic, i)
        assert math.hypot(dx, dy) == pytest.approx(math.hypot(x, y))
        assert logic._goal(i).z == pytest.approx(HOME.z + z)


def test_compass_directions_when_align_is_off():
    logic = started(NORTH, align_with_takeoff_heading=False)
    assert offset(logic, 1) == pytest.approx((10.0, 0.0))
    assert logic._goal(1).yaw == pytest.approx(EAST)


def test_straight_up_mission_is_not_turned():
    logic = make(waypoints=[(0.0, 0.0, 5.0)], align_with_takeoff_heading=True)
    logic.step(ready())
    assert logic.rotation == 0.0
    assert logic._goal(0).yaw == HOME.yaw


def test_takeoff_says_which_way_the_first_leg_goes():
    logic = started(NORTH, align_with_takeoff_heading=True)
    assert 'first leg toward 000 deg' in logic.detail  # ENU North = compass 000
    east = started(EAST, align_with_takeoff_heading=True)
    assert 'toward 090 deg' in east.detail


def test_full_flight_returns_once_and_completes():
    logic = make()
    logic.step(ready())
    pose, outputs = fly(logic, HOME, 300)
    commands = [o.command for o in outputs if o.command]
    assert commands == ['RETURN']
    assert logic.state == State.RETURN

    logic.step(ready(pose=pose, landed=True, armed=False, in_offboard=False))
    assert logic.state == State.COMPLETE


def test_first_waypoint_is_transit_then_search():
    logic = make()
    logic.step(ready())
    seen = []
    pose = HOME
    for _ in range(300):
        out = logic.step(ready(pose=pose, landed=False))
        if logic.state not in seen:
            seen.append(logic.state)
        if out.setpoint is not None:
            pose = out.setpoint
    assert seen == [State.TAKEOFF, State.TRANSIT, State.SEARCH, State.RETURN]


def test_setpoint_never_moves_faster_than_cruise_speed():
    logic = make(cruise_speed_m_s=2.0, tick_period_s=0.1)
    logic.step(ready())
    _, outputs = fly(logic, HOME, 300)
    points = [o.setpoint for o in outputs if o.setpoint is not None]
    for a, b in zip(points, points[1:]):
        step = ((a.x - b.x) ** 2 + (a.y - b.y) ** 2) ** 0.5
        assert step <= 2.0 * 0.1 + 1e-9


def test_hold_time_at_each_waypoint():
    logic = make(waypoints=[(0.0, 0.0, 5.0), (0.0, 0.0, 6.0)],
                 waypoint_hold_s=1.0, tick_period_s=0.1)
    logic.step(ready())
    at_first = Pose(HOME.x, HOME.y, HOME.z + 5.0, HOME.yaw)
    logic.step(ready(pose=at_first, landed=False))  # Takeoff done
    assert logic.state == State.TRANSIT

    ticks = 0
    while logic.state == State.TRANSIT:
        logic.step(ready(pose=at_first, landed=False))
        ticks += 1
    # Arrival tick, then 1.0 s of holding at 0.1 s per tick
    assert ticks == 11
    assert logic.state == State.SEARCH


# ---- leaving early -----------------------------------------------------------------

def test_pilot_takeover_stops_setpoints_without_commands():
    logic = make()
    logic.step(ready())
    out = logic.step(ready(in_offboard=False, landed=False))
    assert logic.state == State.PILOT
    assert out.setpoint is None and out.command is None
    # Flipping back to Offboard does not restart the mission
    assert logic.step(ready(landed=False)).setpoint is None
    assert logic.state == State.PILOT


def test_safety_event_sends_return():
    logic = make()
    logic.step(ready())
    out = logic.step(ready(landed=False, safety_event='battery 29%'))
    assert logic.state == State.RETURN
    assert out.command == 'RETURN'
    assert 'battery' in logic.detail


def test_px4_leaving_offboard_during_return_is_not_a_takeover():
    logic = make()
    logic.step(ready())
    logic.step(ready(landed=False, safety_event='test'))
    logic.step(ready(landed=False, in_offboard=False))
    assert logic.state == State.RETURN


# ---- refusing bad missions -----------------------------------------------------------

@pytest.mark.parametrize('waypoints, message', [
    ([], 'no waypoints'),
    ([(600.0, 0.0, 10.0)], 'from home'),
    ([(0.0, 0.0, 0.5)], 'minimum'),
    ([(0.0, 0.0, 60.0)], r'60.0 m up \(limit 50.0 m\)'),
])
def test_bad_missions_are_refused(waypoints, message):
    with pytest.raises(ValueError, match=message):
        make(waypoints=waypoints)


def test_default_limits_are_100_m_out_and_50_m_up():
    make(waypoints=[(100.0, 0.0, 50.0)])  # Exactly at both limits: accepted
    with pytest.raises(ValueError, match='101 m from home'):
        make(waypoints=[(101.0, 0.0, 10.0)])
    with pytest.raises(ValueError, match='takeoff altitude 55.0 m is above'):
        make(takeoff_altitude_m=55.0)


# ---- backup disarm after landing ---------------------------------------------------

def returning(**kwargs):
    """Return a MissionLogic that has reached RETURN."""
    logic = make(**kwargs)
    logic.step(ready())
    logic.step(ready(landed=False, safety_event='test'))
    assert logic.state == State.RETURN
    return logic


def on_ground_armed():
    return ready(landed=True, armed=True, in_offboard=False)


def test_disarm_sent_once_if_px4_stays_armed_after_landing():
    logic = returning(landed_disarm_s=5.0, tick_period_s=0.1)
    commands = [logic.step(on_ground_armed()).command for _ in range(200)]
    assert [c for c in commands if c] == ['DISARM']
    # First landed tick starts the clock at 0, then 5.0 s at 0.1 s per tick
    assert commands.index('DISARM') == 50
    assert logic.state == State.RETURN


def test_no_disarm_while_still_flying_home():
    logic = returning()
    for _ in range(200):
        assert logic.step(ready(landed=False, in_offboard=False)).command is None


def test_land_detector_flicker_restarts_the_clock():
    logic = returning(landed_disarm_s=5.0, tick_period_s=0.1)
    for _ in range(40):
        logic.step(on_ground_armed())
    logic.step(ready(landed=False, in_offboard=False))  # Not landed after all
    commands = [logic.step(on_ground_armed()).command for _ in range(45)]
    assert 'DISARM' not in commands


def test_complete_once_disarmed():
    logic = returning(landed_disarm_s=5.0, tick_period_s=0.1)
    for _ in range(60):
        logic.step(on_ground_armed())
    logic.step(ready(landed=True, armed=False, in_offboard=False))
    assert logic.state == State.COMPLETE


def test_pilot_landing_is_left_to_the_pilot():
    logic = make()
    logic.step(ready())
    logic.step(ready(landed=False, in_offboard=False))  # Pilot takes over
    commands = [logic.step(on_ground_armed()).command for _ in range(200)]
    assert not any(commands)
    assert logic.state == State.PILOT
