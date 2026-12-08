# Flight file format (proposal)

**Status: PROPOSED.** `drone_perception/map_logger.py` is still a stub, so there was no
format to read. This is the format Mission Control reads for the post-flight review.
It is built only from what `map_logger` already subscribes to (see its docstring).
The simulator in `server/map-logger.js` writes it today. That file is a reference
implementation to port to Python.

To change anything here, tell the UI owner (Azzam). The reader is `server/flight-store.js`.

## Where

One folder per run, created by `drone_bringup/launch_helpers.flight_dir()`:

```
~/ersds_flights/
  2026-11-28_14-03-12/          %Y-%m-%d_%H-%M-%S, Pi local time (may be wrong without an RTC battery)
    map.json                    this format, rewritten every second by map_logger
    snapshots/target_3.jpg      image crops (fpga_bridge), referenced by Target.snapshot_file
    bag/                        rosbag (drone.launch.py), not read by the UI
```

Mission Control reads `ERSDS_FLIGHTS_DIR` (default `~/ersds_flights`). When the UI runs on the
Pi, that is the same folder. When it runs on a laptop, copy the flight folders from the
SD card first.

## Writing rules

- Rewrite `map.json` **every second** and on shutdown, as the docstring says ("so a crash loses nothing").
- Write **atomically**: write `map.json.tmp`, then rename it over `map.json`. A power cut must
  never leave a half-written file.
- Set `"complete": true` in the last write, when the mission reaches `COMPLETE` or the node
  shuts down cleanly. A file with `complete: false` means the flight was interrupted.
- Field names are snake_case and match the ROS messages, so Python can dump messages almost as is.

## `map.json`

```jsonc
{
  "format": "ersds.flight_map",          // fixed
  "version": 1,                          // bump on breaking changes
  "flight_dir": "2026-11-28_14-03-12",   // folder name
  "written_by": "map_logger",
  "started_at": "2026-11-28T19:03:12Z",  // wall clock, best effort (no RTC = can be wrong)
  "updated_at": "2026-11-28T19:08:40Z",
  "elapsed_s": 328.0,                    // seconds since the flight started (monotonic, trust this one)
  "complete": true,

  "home":        { "latitude": 47.397742, "longitude": 8.545594, "altitude_m": 488.0 },
  "search_area": { "latitudes": [..], "longitudes": [..] },   // same keys as mission.yaml
  "search_altitude_m": 20.0,
  "waypoints":   [ { "latitude": .., "longitude": .. } ],     // optional: survey_planner output
  "payload_drop": {                                           // null if no payload on this mission
    "mode": "first_target",              // "point" or "first_target"
    "latitude": .., "longitude": ..,     // planned point, or where it was released
    "released": true, "released_elapsed_s": 41.3,
    "target_id": 1                       // set when dropped over a target
  },

  "mission_state": {                     // last /autonomy/mission_state (MissionState.msg)
    "state": 7, "state_name": "COMPLETE",
    "current_waypoint": 11, "total_waypoints": 12, "detail": "Landed and disarmed"
  },
  "state_history": [                     // one entry per state change
    { "elapsed_s": 1.0, "state": 2, "state_name": "TAKEOFF", "detail": "" }
  ],
  "safety_events": [                     // /autonomy/safety_event (SafetyEvent.msg). Optional:
    { "elapsed_s": 301.2, "reason": 1, "reason_name": "LOW_BATTERY",   // map_logger does not
      "action": 1, "action_name": "RETURN", "detail": "battery 29 %" } // subscribe to it yet
  ],

  "track": [                             // from /fmu/out/vehicle_global_position, about 1 point/s
    { "elapsed_s": 12.0, "latitude": .., "longitude": .., "altitude_m": 20.0 }
  ],

  "coverage": {                          // same content as /mapping/coverage (nav_msgs/OccupancyGrid)
    "origin": { "latitude": .., "longitude": .. },   // south-west corner of cell (0, 0)
    "resolution_m": 2.0,
    "width": 72, "height": 70,
    "data": [ -1, 0, 100, ... ]          // row-major, row 0 = southern edge (OccupancyGrid order)
  },

  "targets": [                           // last /perception/targets, Target.msg field for field
    {
      "id": 3, "latitude": .., "longitude": .., "position_uncertainty_m": 0.8,
      "confidence": 0.92, "sensors": 3, "hit_count": 26,
      "first_seen": { "sec": 1795892012, "nanosec": 0 },
      "last_seen":  { "sec": 1795892020, "nanosec": 0 },
      "snapshot_file": "snapshots/target_3.jpg"
    }
  ]
}
```

### Coverage values

| Value | Meaning |
| --- | --- |
| `-1` | Outside the search area |
| `0` | Inside the area, not seen by a camera yet |
| `100` | Seen by the narrower camera's footprint at least once |

Cell `(col, row)` covers `[col·res, (col+1)·res]` metres east and `[row·res, (row+1)·res]` metres
north of `origin`. The UI computes "% covered" = cells at 100 / cells ≥ 0.

### Enumerations

As in `drone_interfaces`. `state`: 0 IDLE, 1 PLAN, 2 TAKEOFF, 3 TRANSIT, 4 SEARCH, 5 INVESTIGATE,
6 RETURN, 7 COMPLETE. `sensors`: 1 visible, 2 thermal, 3 both. `reason`: 1 LOW_BATTERY,
2 TOO_FAR_FROM_HOME, 3 MISSION_TIMEOUT, 4 GPS_INVALID, 5 PERCEPTION_SILENT, 6 PX4_LINK_LOST.
`action`: 1 RETURN, 2 LAND.

## Python sketch for map_logger

```python
import json, os

def write_map(path, doc):
    tmp = path + '.tmp'
    with open(tmp, 'w') as f:
        json.dump(doc, f)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)          # atomic on Linux

# Target -> dict: rosidl_runtime_py.message_to_ordereddict(target) gives these keys
```

## Open points for the team

1. Is a coverage grid enough for "map visualization, stored on board"? Or do we also want a
   stitched image (FPGA/OpenCV)? If so, add `"mosaic": {"file": "mosaic.png", "bounds": [...]}`.
   The UI can then draw it under the coverage.
2. Should `map_logger` also subscribe to `/autonomy/safety_event`, so the file records why a mission ended?
3. Grid resolution: 2 m keeps the file small (a 200 m × 200 m area is 10 000 cells).
