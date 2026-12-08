"""target_localizer: Turns pixel detections into ground latitude and longitude.

Matches each detection to the drone pose at that timestamp, projects the
pixel to the ground, merges visible and thermal hits, and removes repeats of
the same target.

Subscribes:
    /perception/rgb/detections          vision_msgs/Detection2DArray
    /perception/thermal/detections      vision_msgs/Detection2DArray
    /fmu/out/vehicle_local_position_v*  px4_msgs/VehicleLocalPosition
    /fmu/out/vehicle_global_position*   px4_msgs/VehicleGlobalPosition
    /fmu/out/vehicle_attitude*          px4_msgs/VehicleAttitude
Publishes:
    /perception/targets                 drone_interfaces/TargetArray
Parameters: perception.yaml, cameras.yaml
"""

import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node


class TargetLocalizer(Node):
    """Turns pixel detections into ground latitude and longitude."""

    def __init__(self):
        super().__init__('target_localizer')
        # TODO: declare parameters, create publishers, subscribers and timers.
        self.get_logger().info('target_localizer started (stub)')


def main(args=None):
    rclpy.init(args=args)
    node = TargetLocalizer()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
