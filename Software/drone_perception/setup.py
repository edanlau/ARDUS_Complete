from setuptools import find_packages, setup

package_name = 'drone_perception'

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
    description='Perception for the ERSDS search and rescue drone',
    license='MIT',
    extras_require={'test': ['pytest']},
    entry_points={
        'console_scripts': [
            'fpga_bridge = drone_perception.fpga_bridge:main',
            'thermal_detector = drone_perception.thermal_detector:main',
            'target_localizer = drone_perception.target_localizer:main',
            'map_logger = drone_perception.map_logger:main',
            'sim_detector = drone_perception.sim_detector:main',
        ],
    },
)
