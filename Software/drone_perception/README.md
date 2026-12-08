# drone_perception

The seeing half. Turns camera data into located targets and a search map.

| Node | Job |
| --- | --- |
| `fpga_bridge` | UDP packets from the Cora Z7 → `vision_msgs/Detection2DArray`. |
| `thermal_detector` | Thermal image → warm person-sized blobs → detections. |
| `target_localizer` | Detection + drone pose at that instant → ground lat/lon; merges and de-duplicates. |
| `map_logger` | Covered-ground grid + target list, written to the flight folder every second. |
| `sim_detector` | Simulation only: fake detections in place of the FPGA. |

Each node file's docstring lists its topics. Config: `drone_bringup/config/perception.yaml`,
`cameras.yaml`, `fpga.yaml`.
