"""mission_watch: /autonomy/mission_state as one readable line, for people watching.

`ros2 topic echo` prints every message in full, 10 times a second, with the
header stamp as seconds and nanoseconds since 1970. This prints instead:

    18:34:12.153  SEARCH       to waypoint 6 of 14

Time is local, to the millisecond. In a terminal the line updates in place,
and a new line starts only when the state or detail changes, so the scrollback
is the flight's history. Piped to a file, only the changes are written.

The line updating in place is cut to the window width: a wrapped line cannot be
redrawn with a carriage return, and would add a row every message. Once the
state changes, the finished line is written out in full.

    ros2 run drone_autonomy mission_watch

Subscribes:
    /autonomy/mission_state             drone_interfaces/MissionState
"""

from datetime import datetime
import shutil
import sys

from drone_interfaces.msg import MissionState
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node

STATE_WIDTH = 12  # Longest name, INVESTIGATE, plus a space
CUT_MARK = '...'


def stamp_text(sec, nanosec):
    """Return a ROS header stamp as local time with milliseconds, e.g. 18:34:12.153."""
    # Seconds and milliseconds separately: sec + nanosec / 1e9 as one float can
    # round 12.9999999 up to 13.000.
    return datetime.fromtimestamp(sec).strftime('%H:%M:%S') + f'.{nanosec // 1_000_000:03d}'


def format_line(sec, nanosec, state_name, detail):
    """Return the one-line view of a mission state."""
    return f'{stamp_text(sec, nanosec)}  {state_name:<{STATE_WIDTH}} {detail}'


def fit(line, columns):
    """Return line cut to fit a terminal row of this many columns, without wrapping.

    The last column is left empty: writing to it makes some terminals wrap.
    A cut line ends with '...'.
    """
    room = max(columns - 1, len(CUT_MARK))
    if len(line) <= room:
        return line
    return line[:room - len(CUT_MARK)] + CUT_MARK


def columns():
    """Return the terminal width now (it can be resized while running)."""
    return shutil.get_terminal_size().columns


class MissionWatch(Node):
    """Prints mission_state compactly."""

    def __init__(self):
        super().__init__('mission_watch')
        self.live = sys.stdout.isatty()  # Update one line in place, or print changes only
        self.last_key = None
        self.width = 0  # Length of the line on screen, to blank out leftovers
        self.full_line = ''  # The uncut text of the line on screen
        self.create_subscription(
            MissionState, '/autonomy/mission_state', self._on_state, 10)

    def _on_state(self, msg):
        name = msg.state_name or str(msg.state)  # state_name is empty from older builds
        line = format_line(msg.header.stamp.sec, msg.header.stamp.nanosec, name, msg.detail)
        key = (msg.state, msg.detail)
        changed = key != self.last_key
        self.last_key = key

        if not self.live:
            if changed:
                print(line, flush=True)
            return
        if changed and self.width:
            self._finish_line()
        shown = fit(line, columns())
        # Pad with spaces to blank a longer previous line, but never past the edge.
        sys.stdout.write('\r' + shown.ljust(min(self.width, columns() - 1)))
        sys.stdout.flush()
        self.width = len(shown)
        self.full_line = line

    def _finish_line(self):
        """Rewrite the line on screen in full and move below it, for the scrollback.

        Wrapping is fine here: nothing redraws this line again.
        """
        sys.stdout.write('\r' + self.full_line.ljust(self.width) + '\n')
        self.width = 0


def main(args=None):
    rclpy.init(args=args)
    node = MissionWatch()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        if node.live and node.width:
            node._finish_line()
            sys.stdout.flush()
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
