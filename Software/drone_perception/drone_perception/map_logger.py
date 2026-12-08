"""map_logger: Builds and saves the search map.

Keeps a grid of ground the cameras have covered plus the target list, and
writes both to the flight folder every second so a crash loses nothing.

Subscribes:
    /fmu/out/vehicle_global_position*   px4_msgs/VehicleGlobalPosition
    /perception/targets                 drone_interfaces/TargetArray
    /autonomy/mission_state             drone_interfaces/MissionState
Publishes:
    /mapping/coverage                   nav_msgs/OccupancyGrid
Parameters: cameras.yaml, output_dir
"""

import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node


class MapLogger(Node):
    """Builds and saves the search map."""

    def __init__(self):
        super().__init__('map_logger')
        # TODO: declare parameters, create publishers, subscribers and timers.
        self.get_logger().info('map_logger started (stub)')


def main(args=None):
    rclpy.init(args=args)
    node = MapLogger()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
