"""QoS profiles and topic names shared by the nodes that talk to PX4."""

from rclpy.qos import DurabilityPolicy, HistoryPolicy, QoSProfile, ReliabilityPolicy

# Subscribing to /fmu/out/*. PX4 publishes best effort, and the default
# (reliable) QoS receives nothing. Volatile durability is compatible with any
# publisher.
PX4_OUT_QOS = QoSProfile(
    reliability=ReliabilityPolicy.BEST_EFFORT,
    durability=DurabilityPolicy.VOLATILE,
    history=HistoryPolicy.KEEP_LAST,
    depth=1,
)

# Publishing to /fmu/in/*: the profile PX4's own ROS 2 examples use.
PX4_IN_QOS = QoSProfile(
    reliability=ReliabilityPolicy.BEST_EFFORT,
    durability=DurabilityPolicy.TRANSIENT_LOCAL,
    history=HistoryPolicy.KEEP_LAST,
    depth=1,
)

# Fallbacks if px4_topics.yaml is not loaded. Versioned topics carry a _vN
# suffix that changes with PX4 releases; check them with `ros2 topic list`.
DEFAULT_TOPICS = {
    'vehicle_status': '/fmu/out/vehicle_status_v1',
    'vehicle_local_position': '/fmu/out/vehicle_local_position_v1',
    'vehicle_land_detected': '/fmu/out/vehicle_land_detected',
    'offboard_control_mode': '/fmu/in/offboard_control_mode',
    'trajectory_setpoint': '/fmu/in/trajectory_setpoint',
    'vehicle_command': '/fmu/in/vehicle_command',
    'battery_status': '/fmu/out/battery_status_v1',
}


def px4_topic(node, name):
    """Return the PX4 topic for name, from parameter px4_topics.<name>."""
    return node.declare_parameter('px4_topics.' + name, DEFAULT_TOPICS[name]).value
