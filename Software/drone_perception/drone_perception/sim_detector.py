"""sim_detector: Fake detections for Gazebo, standing in for the FPGA.

Simulation only. Publishes on the same topic as fpga_bridge, so
target_localizer cannot tell the difference. Either detect the person model in
the bridged Gazebo camera image, or project its known pose into the camera.

Subscribes:
    /sim/rgb/image_raw                  sensor_msgs/Image (from ros_gz_bridge)
Publishes:
    /perception/rgb/detections          vision_msgs/Detection2DArray
"""

import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node


class SimDetector(Node):
    """Fake detections for Gazebo, standing in for the FPGA."""

    def __init__(self):
        super().__init__('sim_detector')
        # TODO: declare parameters, create publishers, subscribers and timers.
        self.get_logger().info('sim_detector started (stub)')


def main(args=None):
    rclpy.init(args=args)
    node = SimDetector()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
