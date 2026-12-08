"""Real flights. Started at boot by systemd/ersds-drone.service.

    ros2 launch drone_bringup drone.launch.py

Options:
    mission:=<scenario>   Load a scenario on top of mission.yaml and safety.yaml:
                          it lists only what it changes, and its values win.
                          A name (field_square) or file name (field_square.yaml)
                          is looked up in config/missions/; anything with a "/"
                          is used as a path. Default: none, so mission.yaml alone
                          (a 5 m hover over the takeoff point).
    perception:=true      Also start the thermal camera driver and the perception
                          nodes, and turn on the perception heartbeat checks that
                          safety.yaml enables. Default false: the drone has no
                          camera yet and the perception nodes are still stubs.
    px4_serial:=/dev/...  Serial port wired to the Pixhawk's TELEM2.
    px4_baud:=921600      Must match SER_TEL2_BAUD on the Pixhawk.
    thermal_device:=/dev/video0

Everything for one run (map, snapshots, bag) goes into one folder under
~/ersds_flights.
"""

import os

from drone_bringup import launch_helpers as h
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument, LogInfo, OpaqueFunction
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node

TRUE_WORDS = ('true', '1', 'yes', 'on')


def scenario_path(value):
    """Return the scenario file for mission:=value, or None for no scenario.

    Raises RuntimeError if it does not exist, so a typo stops the launch
    instead of silently flying mission.yaml.
    """
    value = value.strip()
    if not value or value == 'none':
        return None
    if '/' in value:
        path = os.path.expanduser(value)
    else:
        name = value if value.endswith('.yaml') else value + '.yaml'
        path = h.config(os.path.join('missions', name))
    if not os.path.isfile(path):
        missions = os.path.dirname(h.config(os.path.join('missions', 'x')))
        available = sorted(f[:-5] for f in os.listdir(missions) if f.endswith('.yaml'))
        raise RuntimeError(f'mission scenario not found: {path}\n'
                           f'Available in {missions}: {", ".join(available)}')
    return path


def launch_setup(context):
    scenario = scenario_path(LaunchConfiguration('mission').perform(context))
    perception = LaunchConfiguration('perception').perform(context).lower() in TRUE_WORDS
    out = h.flight_dir('~/ersds_flights')
    # Loaded last by the nodes a scenario can change.
    extra = [scenario] if scenario else []

    actions = [
        LogInfo(msg=f'ERSDS flight: mission.yaml'
                    f'{" + " + os.path.basename(scenario) if scenario else " (no scenario)"}, '
                    f'perception {"on" if perception else "off"}, output {out}'),

        h.xrce_agent('serial', '--dev', LaunchConfiguration('px4_serial'),
                     '-b', LaunchConfiguration('px4_baud')),

        # Flight
        h.node('drone_autonomy', 'offboard_controller', 'px4_topics.yaml'),
        h.node('drone_autonomy', 'mission_manager',
               'mission.yaml', 'safety.yaml', 'px4_topics.yaml', *extra),
        h.node('drone_autonomy', 'survey_planner', 'mission.yaml', 'cameras.yaml', *extra),
        # Without perception there is nothing to hear from, so both heartbeat
        # checks are forced off; with it, they follow safety.yaml.
        h.node('drone_autonomy', 'safety_monitor', 'safety.yaml', 'px4_topics.yaml', *extra,
               extra_params=None if perception else {'check_rgb_heartbeat': False,
                                                     'check_thermal_heartbeat': False}),

        h.bag_record(out),
    ]

    if perception:
        actions += [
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
            h.node('drone_perception', 'thermal_detector',
                   'perception.yaml', 'cameras.yaml', 'px4_topics.yaml'),
            h.node('drone_perception', 'target_localizer',
                   'perception.yaml', 'cameras.yaml', 'px4_topics.yaml'),
            h.node('drone_perception', 'map_logger', 'cameras.yaml', 'px4_topics.yaml',
                   extra_params={'output_dir': out}),
            *h.camera_transforms(),
        ]
    return actions


def generate_launch_description():
    return LaunchDescription([
        DeclareLaunchArgument(
            'mission', default_value='',
            description='Scenario name in config/missions/, or a path; loaded after '
                        'mission.yaml and safety.yaml. Empty: mission.yaml alone'),
        DeclareLaunchArgument(
            'perception', default_value='false',
            description='Also start the thermal camera and the perception nodes'),
        DeclareLaunchArgument('px4_serial', default_value='/dev/ttyAMA0'),
        DeclareLaunchArgument('px4_baud', default_value='921600'),
        DeclareLaunchArgument('thermal_device', default_value='/dev/video0'),
        OpaqueFunction(function=launch_setup),
    ])
