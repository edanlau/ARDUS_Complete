"""Check the Python enums use the same numbers as the drone_interfaces messages.

mission_logic.State and safety_logic.Reason are copies of constants defined in
.msg files, kept separate so the logic modules need no ROS. If one side changes
without the other, a number would silently mean the wrong thing.
"""

from pathlib import Path
import re

from drone_autonomy.mission_logic import State
from drone_autonomy.safety_logic import Reason
import pytest

MSG_DIR = Path(__file__).resolve().parents[2] / 'drone_interfaces' / 'msg'
needs_msgs = pytest.mark.skipif(not MSG_DIR.is_dir(),
                                reason='drone_interfaces source not found')


def constants(msg_file):
    """Return {NAME: value} for every 'uint8 NAME=value' line in a .msg file."""
    text = (MSG_DIR / msg_file).read_text()
    return {name: int(value)
            for name, value in re.findall(r'^uint8\s+([A-Z_0-9]+)\s*=\s*(\d+)', text, re.M)}


@needs_msgs
def test_mission_states_match_mission_state_msg():
    assert {s.name: s.value for s in State} == constants('MissionState.msg')


@needs_msgs
def test_safety_reasons_match_safety_event_msg():
    reasons = {k: v for k, v in constants('SafetyEvent.msg').items()
               if not k.startswith('ACTION_')}
    assert {r.name: r.value for r in Reason} == reasons
