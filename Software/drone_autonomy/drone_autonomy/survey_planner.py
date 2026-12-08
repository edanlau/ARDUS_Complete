"""survey_planner: Turns a search area into a lawnmower list of waypoints.

Track spacing is the ground footprint of the narrower camera at search
altitude, reduced by the overlap setting. Keep the geometry in a plain Python
module so it can be unit-tested without ROS.

Services:
    /autonomy/plan_survey               drone_interfaces/PlanSurvey (server)
Parameters: mission.yaml, cameras.yaml
"""

import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node


class SurveyPlanner(Node):
    """Turns a search area into a lawnmower list of waypoints."""

    def __init__(self):
        super().__init__('survey_planner')
        # TODO: declare parameters, create publishers, subscribers and timers.
        self.get_logger().info('survey_planner started (stub)')


def main(args=None):
    rclpy.init(args=args)
    node = SurveyPlanner()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
