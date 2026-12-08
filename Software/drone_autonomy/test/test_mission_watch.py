"""Tests for mission_watch's formatting, with no ROS running."""

from datetime import datetime

from drone_autonomy.mission_watch import fit, format_line, stamp_text


def local(sec):
    return datetime.fromtimestamp(sec).strftime('%H:%M:%S')


def test_stamp_is_local_time_to_the_millisecond():
    sec = 1796254412
    assert stamp_text(sec, 153_252_863) == local(sec) + '.153'
    assert stamp_text(sec, 0) == local(sec) + '.000'
    assert stamp_text(sec, 999_999_999) == local(sec) + '.999'  # Truncated, never rounded up


def test_line_lines_up_states_of_any_length():
    a = format_line(1796254412, 0, 'IDLE', 'waiting for pose')
    b = format_line(1796254412, 0, 'INVESTIGATE', 'target 1')
    assert a.index('waiting') == b.index('target')
    assert a.endswith('IDLE         waiting for pose')


def test_long_lines_are_cut_to_the_window_without_wrapping():
    pilot = format_line(1796254412, 0, 'PILOT', 'PX4 left Offboard (pilot takeover or a '
                        'PX4 failsafe); the Pi is hands off')
    assert len(pilot) == 100
    cut = fit(pilot, 80)
    assert len(cut) == 79  # The last column stays empty
    assert cut.endswith('...') and pilot.startswith(cut[:-3])


def test_short_lines_and_tiny_windows():
    line = format_line(1796254412, 0, 'SEARCH', 'to waypoint 6 of 14')
    assert fit(line, 80) == line  # Fits: unchanged
    assert fit(line, len(line) + 1) == line  # Exactly fits, last column empty
    assert fit(line, len(line)).endswith('...')
    assert fit(line, 1) == '...'  # Never fails, even in a silly window
