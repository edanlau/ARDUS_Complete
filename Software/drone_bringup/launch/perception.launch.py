"""Bench test the sensors with no flight controller attached.

    ros2 launch drone_bringup perception.launch.py thermal_device:=/dev/video0

target_localizer and map_logger are left out: they need PX4's pose.
"""

from drone_bringup import launch_helpers as h
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node


def generate_launch_description():
    out = h.flight_dir('~/ersds_bench_runs')

    return LaunchDescription([
        DeclareLaunchArgument('thermal_device', default_value='/dev/video0'),

        Node(
            package='v4l2_camera',
            executable='v4l2_camera_node',
            name='thermal_camera',
            parameters=[{'video_device': LaunchConfiguration('thermal_device')}],
            remappings=[
                ('image_raw', '/perception/thermal/image_raw'),
                ('camera_info', '/perception/thermal/camera_info'),
            ],
        ),
        h.node('drone_perception', 'fpga_bridge', 'fpga.yaml', 'perception.yaml',
               extra_params={'output_dir': out}),
        h.node('drone_perception', 'thermal_detector', 'perception.yaml', 'cameras.yaml'),

        *h.camera_transforms(),
    ])
