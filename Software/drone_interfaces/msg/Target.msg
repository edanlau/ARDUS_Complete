# One person or object located on the ground. Published by target_localizer.

# Which sensors have seen this target
uint8 SENSOR_VISIBLE=1
uint8 SENSOR_THERMAL=2
uint8 SENSOR_BOTH=3

uint32 id                           # Stable for the whole flight
float64 latitude                    # WGS84 degrees
float64 longitude                   # WGS84 degrees
float32 position_uncertainty_m      # Rough radius of where the target really is
float32 confidence                  # 0 to 1
uint8 sensors                       # One of the SENSOR_ constants
uint32 hit_count                    # Detections merged into this target
builtin_interfaces/Time first_seen
builtin_interfaces/Time last_seen
string snapshot_file                # Relative to the flight folder; empty if none
