"""Tests for the safety checks, with no ROS and no simulator."""

from drone_autonomy.safety_logic import (
    distance_from_home, height_above_home, Reason, SafetyConfig, SafetyInputs, SafetyLogic)
import pytest

RGB = '/perception/rgb/detections'
THERMAL = '/perception/thermal/detections'
TICK = 0.5


def make(**kwargs):
    return SafetyLogic(SafetyConfig(**kwargs))


def healthy(now, **overrides):
    """Return inputs for a healthy drone flying the mission at time now."""
    values = {
        'now': now, 'flying': True, 'last_px4_s': now, 'position_valid': True,
        'distance_from_home_m': 10.0, 'battery_percent': 80.0,
        'last_heartbeat_s': {RGB: now, THERMAL: now},
    }
    values.update(overrides)
    return SafetyInputs(**values)


def run(logic, start, seconds, **overrides):
    """Tick every 0.5 s from start; return (time, event) for each tick."""
    results = []
    ticks = int(round(seconds / TICK))
    for i in range(ticks + 1):
        now = start + i * TICK
        values = dict(overrides)
        for key, value in overrides.items():
            if callable(value):
                values[key] = value(now)
        results.append((now, logic.step(healthy(now, **values))))
    return results


def first_event(results):
    for now, event in results:
        if event is not None:
            return now, event
    return None, None


# ---- quiet when it should be ------------------------------------------------------

def test_healthy_flight_raises_nothing():
    logic = make(heartbeats=(RGB, THERMAL))
    assert first_event(run(logic, 100.0, 300.0)) == (None, None)


def test_nothing_is_checked_on_the_ground():
    logic = make(heartbeats=(RGB,))
    bad = healthy(100.0, flying=False, battery_percent=5.0, position_valid=False,
                  last_px4_s=0.0, last_heartbeat_s={})
    assert logic.step(bad) is None


def test_unknown_battery_is_not_a_low_battery():
    logic = make()
    assert first_event(run(logic, 0.0, 60.0, battery_percent=None)) == (None, None)


# ---- each check ------------------------------------------------------------------

def test_low_battery_must_last_before_it_counts():
    logic = make(min_battery_percent=30.0, battery_low_s=3.0)
    # A dip under load: 2 s below the limit, then back up
    dip = run(logic, 0.0, 2.0, battery_percent=25.0)
    recovered = run(logic, 2.5, 10.0, battery_percent=35.0)
    assert first_event(dip + recovered) == (None, None)

    now, event = first_event(run(logic, 20.0, 10.0, battery_percent=25.0))
    assert event.reason == Reason.LOW_BATTERY
    assert now == pytest.approx(23.0)
    assert '25%' in event.detail and '30%' in event.detail


def test_too_far_from_home():
    logic = make(max_distance_from_home_m=500.0)
    event = logic.step(healthy(5.0, distance_from_home_m=501.0))
    assert event.reason == Reason.TOO_FAR_FROM_HOME
    assert '501 m' in event.detail


def test_too_high_above_home():
    logic = make(max_height_above_home_m=50.0)
    assert logic.step(healthy(5.0, height_above_home_m=50.0)) is None
    event = logic.step(healthy(5.5, height_above_home_m=51.0))
    assert event.reason == Reason.TOO_HIGH
    assert '51 m above home' in event.detail and '50 m' in event.detail


def test_height_counts_from_mission_home():
    # Home is 12 m up in PX4's frame (e.g. launched from a hill above the origin).
    assert height_above_home(62.0, 12.0) == pytest.approx(50.0)
    assert height_above_home(10.0, 12.0) == pytest.approx(-2.0)
    assert height_above_home(None, 12.0) is None
    assert height_above_home(10.0, None) is None


def test_distance_counts_from_mission_home_not_origin():
    # PX4's origin is (0, 0), but the mission started 300 m east of it.
    home = (300.0, 0.0)
    assert distance_from_home((300.0, 0.0), home) == 0.0
    assert distance_from_home((0.0, 0.0), home) == pytest.approx(300.0)
    assert distance_from_home((303.0, 4.0), home) == pytest.approx(5.0)


def test_distance_unknown_without_position_or_home():
    assert distance_from_home(None, (0.0, 0.0)) is None
    assert distance_from_home((10.0, 0.0), None) is None
    # And an unknown distance never trips the check.
    logic = make(max_distance_from_home_m=10.0)
    assert logic.step(healthy(5.0, distance_from_home_m=None)) is None


def test_mission_time_counts_from_takeoff():
    logic = make(max_mission_time_s=60.0)
    now, event = first_event(run(logic, 1000.0, 120.0))
    assert event.reason == Reason.MISSION_TIMEOUT
    assert now == pytest.approx(1060.0)


def test_gps_invalid_must_last():
    logic = make(gps_invalid_s=1.0)
    now, event = first_event(run(logic, 0.0, 5.0, position_valid=lambda t: t < 2.0))
    assert event.reason == Reason.GPS_INVALID
    assert now == pytest.approx(3.0)


def test_px4_link_lost():
    logic = make(px4_timeout_s=2.0)
    now, event = first_event(run(logic, 0.0, 10.0, last_px4_s=lambda t: min(t, 4.0)))
    assert event.reason == Reason.PX4_LINK_LOST
    assert now == pytest.approx(6.5)


# ---- perception heartbeats -----------------------------------------------------------

def test_silent_detection_topic_sends_home():
    logic = make(heartbeats=(RGB, THERMAL), heartbeat_timeout_s=2.0)
    beats = {RGB: 0.0, THERMAL: 0.0}

    def heartbeats(now):
        beats[RGB] = now  # Visible camera keeps going
        beats[THERMAL] = min(now, 10.0)  # Thermal stops at t = 10
        return dict(beats)

    now, event = first_event(run(logic, 0.0, 20.0, last_heartbeat_s=heartbeats))
    assert event.reason == Reason.PERCEPTION_SILENT
    assert THERMAL in event.detail
    assert now == pytest.approx(12.5)


def test_never_heard_counts_from_takeoff():
    logic = make(heartbeats=(RGB,), heartbeat_timeout_s=2.0)
    now, event = first_event(run(logic, 50.0, 10.0, last_heartbeat_s={}))
    assert event.reason == Reason.PERCEPTION_SILENT
    assert now == pytest.approx(52.5)


def test_unwatched_topics_are_ignored():
    logic = make(heartbeats=())  # e.g. simulation without perception
    assert first_event(run(logic, 0.0, 60.0, last_heartbeat_s={})) == (None, None)


# ---- latching and resetting ----------------------------------------------------------

def test_first_problem_is_latched_until_the_mission_stops_flying():
    logic = make(max_distance_from_home_m=100.0)
    first = logic.step(healthy(1.0, distance_from_home_m=150.0))
    # Back in range, and now the battery is low too: still the first event
    later = logic.step(healthy(1.5, distance_from_home_m=50.0, battery_percent=5.0))
    assert later == first
    assert first.reason == Reason.TOO_FAR_FROM_HOME

    assert logic.step(healthy(2.0, flying=False)) is None
    assert logic.step(healthy(3.0)) is None  # Next flight starts clean


def test_checks_are_tried_in_order():
    logic = make(px4_timeout_s=2.0)
    event = logic.step(healthy(10.0, last_px4_s=5.0, battery_percent=5.0,
                               distance_from_home_m=10_000.0))
    assert event.reason == Reason.PX4_LINK_LOST


@pytest.mark.parametrize('kwargs', [
    {'min_battery_percent': 120.0},
    {'max_mission_time_s': 0.0},
    {'heartbeat_timeout_s': -1.0},
])
def test_bad_limits_are_refused(kwargs):
    with pytest.raises(ValueError):
        make(**kwargs)


def test_reason_values_match_the_message():
    # drone_interfaces/msg/SafetyEvent.msg defines the same numbers
    assert [r.value for r in Reason] == [1, 2, 3, 4, 5, 6, 7]
    assert [r.name for r in Reason] == [
        'LOW_BATTERY', 'TOO_FAR_FROM_HOME', 'MISSION_TIMEOUT',
        'GPS_INVALID', 'PERCEPTION_SILENT', 'PX4_LINK_LOST', 'TOO_HIGH',
    ]
