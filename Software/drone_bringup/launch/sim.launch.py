"""Development against PX4 SITL and Gazebo.

Start PX4 first, in another terminal:
    cd ~/PX4-Autopilot && make px4_sitl gz_x500
Then:
    ros2 launch drone_bringup sim.launch.py

To fly, type these in the PX4 console (the pxh> prompt), standing in for the pilot:
    commander mode offboard
    commander arm
SITL has no RC, so switch mode first: PX4 may refuse to arm in Position mode
without one. Arm within ~10 s, or PX4 disarms again for not taking off.

perception:=true also starts the perception nodes and the Gazebo camera bridge;
use the gz_x500_mono_cam_down model for that.

mission:=/full/path/to/scenario.yaml loads a test scenario on top of
mission_sim.yaml and safety.yaml: it lists only what it changes, and its values
win. Scenarios live in config/missions/; run_sim.sh -m <name> picks one.
"""

from drone_bringup import launch_helpers as h
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument, GroupAction
from launch.conditions import IfCondition, UnlessCondition
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node


def generate_launch_description():
    out = h.flight_dir('~/ersds_sim_runs')
    gz_camera_topic = LaunchConfiguration('gz_camera_topic')
    # Loaded last by the nodes a scenario can change. The default repeats
    # mission_sim.yaml, which changes nothing.
    scenario = LaunchConfiguration('mission')

    perception = GroupAction(
        condition=IfCondition(LaunchConfiguration('perception')),
        actions=[
            h.node('drone_perception', 'sim_detector', 'cameras.yaml'),
            h.node('drone_perception', 'target_localizer',
                   'perception.yaml', 'cameras.yaml', 'px4_topics.yaml'),
            h.node('drone_perception', 'map_logger', 'cameras.yaml', 'px4_topics.yaml',
                   extra_params={'output_dir': out}),
            # Gazebo camera -> ROS image, renamed to /sim/rgb/image_raw.
            Node(
                package='ros_gz_bridge',
                executable='parameter_bridge',
                name='gz_camera_bridge',
                arguments=[[gz_camera_topic, '@sensor_msgs/msg/Image[gz.msgs.Image']],
                remappings=[(gz_camera_topic, '/sim/rgb/image_raw')],
            ),
            *h.camera_transforms(),
        ],
    )

    return LaunchDescription([
        DeclareLaunchArgument(
            'perception', default_value='false',
            description='Also start the perception nodes and the Gazebo camera bridge'),
        DeclareLaunchArgument(
            'mission', default_value=h.config('mission_sim.yaml'),
            description='Full path of a scenario YAML loaded after mission_sim.yaml and '
                        'safety.yaml; its values override theirs'),
        # Check the real name with `gz topic -l` while the simulation runs.
        DeclareLaunchArgument(
            'gz_camera_topic',
            default_value='/world/default/model/x500_mono_cam_down_0/link/camera_link'
                          '/sensor/imager/image',
        ),

        h.xrce_agent('udp4', '-p', '8888'),

        h.node('drone_autonomy', 'offboard_controller', 'px4_topics.yaml'),
        h.node('drone_autonomy', 'mission_manager',
               'mission_sim.yaml', 'safety.yaml', 'px4_topics.yaml', scenario),
        h.node('drone_autonomy', 'survey_planner', 'mission_sim.yaml', 'cameras.yaml', scenario),
        # Perception heartbeats: Gazebo has no thermal camera, so that check is
        # always off here; without perception, the visible-camera check is off too.
        # With perception, it follows safety.yaml.
        h.node('drone_autonomy', 'safety_monitor', 'safety.yaml', 'px4_topics.yaml', scenario,
               extra_params={'check_thermal_heartbeat': False},
               condition=IfCondition(LaunchConfiguration('perception'))),
        h.node('drone_autonomy', 'safety_monitor', 'safety.yaml', 'px4_topics.yaml', scenario,
               extra_params={'check_rgb_heartbeat': False, 'check_thermal_heartbeat': False},
               condition=UnlessCondition(LaunchConfiguration('perception'))),

        perception,
    ])
