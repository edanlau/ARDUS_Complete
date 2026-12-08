from setuptools import find_packages, setup

package_name = 'drone_autonomy'

setup(
    name=package_name,
    version='0.0.1',
    packages=find_packages(exclude=['test']),
    data_files=[
        ('share/ament_index/resource_index/packages',
            ['resource/' + package_name]),
        ('share/' + package_name, ['package.xml']),
    ],
    install_requires=['setuptools'],
    zip_safe=True,
    maintainer='eric',
    maintainer_email='edanchuklauzon@gmail.com',
    description='Flight autonomy for the ERSDS search and rescue drone',
    license='MIT',
    extras_require={'test': ['pytest']},
    entry_points={
        'console_scripts': [
            'offboard_controller = drone_autonomy.offboard_controller:main',
            'mission_manager = drone_autonomy.mission_manager:main',
            'survey_planner = drone_autonomy.survey_planner:main',
            'safety_monitor = drone_autonomy.safety_monitor:main',
            'mission_watch = drone_autonomy.mission_watch:main',
        ],
    },
)
