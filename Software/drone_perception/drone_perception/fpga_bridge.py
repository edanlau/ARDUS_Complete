"""fpga_bridge: Receives detection packets from the Cora Z7.

Listens on UDP, stamps each packet with the Pi clock on arrival, and
republishes it as a Detection2DArray. Publishes an empty array for frames
with no detections so safety_monitor can see the link is alive. Saves any
image crops the FPGA sends into the flight folder.

Publishes:
    /perception/rgb/detections          vision_msgs/Detection2DArray
Parameters: fpga.yaml, perception.yaml, output_dir
"""

import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node


class FpgaBridge(Node):
    """Receives detection packets from the Cora Z7."""

    def __init__(self):
        super().__init__('fpga_bridge')
        # TODO: declare parameters, create publishers, subscribers and timers.
        self.get_logger().info('fpga_bridge started (stub)')


def main(args=None):
    rclpy.init(args=args)
    node = FpgaBridge()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
