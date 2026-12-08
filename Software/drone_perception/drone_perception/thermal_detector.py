"""thermal_detector: Finds warm blobs of person size in the thermal image.

OpenCV threshold + contours. Blob size limits are in square metres of
ground and converted to pixels using the current altitude, so one setting
works at any search height.

Subscribes:
    /perception/thermal/image_raw       sensor_msgs/Image
    /fmu/out/vehicle_local_position_v*  px4_msgs/VehicleLocalPosition (best effort),
                                        for altitude (-z = height above home).
                                        On the bench with no PX4, fall back to a
                                        fixed altitude parameter.
Publishes:
    /perception/thermal/detections      vision_msgs/Detection2DArray
Parameters: perception.yaml
"""

import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node


class ThermalDetector(Node):
    """Finds warm blobs of person size in the thermal image."""

    def __init__(self):
        super().__init__('thermal_detector')
        # TODO: declare parameters, create publishers, subscribers and timers.
        self.get_logger().info('thermal_detector started (stub)')


def main(args=None):
    rclpy.init(args=args)
    node = ThermalDetector()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
