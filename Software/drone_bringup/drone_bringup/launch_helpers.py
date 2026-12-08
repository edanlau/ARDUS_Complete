"""Pieces shared by the ERSDS launch files."""

from datetime import datetime
import os

from ament_index_python.packages import get_package_share_directory
from launch.actions import ExecuteProcess
from launch_ros.actions import Node
import yaml


def config(name):
    """Return the installed path of a file in drone_bringup/config."""
    return os.path.join(get_package_share_directory('drone_bringup'), 'config', name)


def flight_dir(root):
    """Create and return a timestamped folder for this run's logs, map and bag.

    The Pi 5 keeps time only with a battery on its RTC connector. Without one,
    and with no network in the field, the clock can be wrong, so the folder
    name is not a reliable flight time.
    """
    path = os.path.join(os.path.expanduser(root), datetime.now().strftime('%Y-%m-%d_%H-%M-%S'))
    os.makedirs(path, exist_ok=True)
    return path


def xrce_agent(*transport_args):
    """Micro XRCE-DDS Agent: the bridge between PX4's uORB topics and ROS 2."""
    return ExecuteProcess(
        cmd=['MicroXRCEAgent', *transport_args],
        name='xrce_agent',
        output='screen',
    )


def node(package, executable, *param_files, extra_params=None, condition=None):
    """Start one of our nodes with its YAML files and any extra parameters.

    A param file given as a name is looked up in drone_bringup/config; anything
    else (such as a LaunchConfiguration holding a full path) is used as it is.
    Later files override earlier ones.
    """
    params = [config(f) if isinstance(f, str) else f for f in param_files]
    if extra_params:
        params.append(extra_params)
    return Node(
        package=package,
        executable=executable,
        name=executable,
        parameters=params,
        output='screen',
        emulate_tty=True,
        condition=condition,
    )


def camera_transforms():
    """Publish each camera's mounting transform, read from cameras.yaml."""
    with open(config('cameras.yaml')) as f:
        cameras = yaml.safe_load(f)['/**']['ros__parameters']
    nodes = []
    for camera, settings in cameras.items():
        m = settings['mount']
        nodes.append(Node(
            package='tf2_ros',
            executable='static_transform_publisher',
            name=f'{camera}_camera_tf',
            arguments=[
                '--x', str(m['x']), '--y', str(m['y']), '--z', str(m['z']),
                '--roll', str(m['roll']), '--pitch', str(m['pitch']), '--yaw', str(m['yaw']),
                '--frame-id', 'base_link', '--child-frame-id', f'{camera}_camera',
            ],
        ))
    return nodes


def bag_record(output_dir):
    """Record everything ours plus PX4's outputs into output_dir/bag."""
    return ExecuteProcess(
        cmd=[
            'ros2', 'bag', 'record',
            '-o', os.path.join(output_dir, 'bag'),
            '-e', '/fmu/out/.*|/autonomy/.*|/perception/.*|/mapping/.*|/tf_static',
        ],
        name='bag_record',
        output='screen',
    )
