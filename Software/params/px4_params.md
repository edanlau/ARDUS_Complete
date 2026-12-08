# PX4 parameters for the ERSDS drone

These live on the Pixhawk 6C, not in ROS. Set them in QGroundControl with the
Pixhawk on USB (**Vehicle Setup > Parameters**, search the name, edit, Save).
Props off the whole time. Some need a reboot: QGC says so; use
**Tools > Reboot Vehicle**.

When everything is set, export the full set with **Tools > Save to file** into
this folder as `FlightReady_Parameters.params`, so a reflashed Pixhawk can be restored in
one step, and fill in the table at the end.

Checked against **PX4 v1.17.0** (names, defaults and allowed values from its
source). After any firmware update, check them again: names can change.

## How the limits stack up

The Pi's checks trip first and PX4's are the backup, in case the Pi software
fails. Each PX4 limit is set a little beyond the matching ROS one.

| Limit | ROS (`safety.yaml`) | PX4 backup |
| --- | --- | --- |
| Distance from home | 100 m → Return | Geofence 120 m → Return |
| Height above home | 50 m → Return | Geofence 60 m → Return |
| Battery | 30% → Return | Warnings only at 25%, 15%, 8% (team decision, see section 3) |
| Pi stops sending setpoints | — | 1 s → Return |
| Return altitude | — | 30 m (below both height limits) |

## 1. Pi link (TELEM2 → uXRCE-DDS)

| Parameter | Set to | Default | Why |
| --- | --- | --- | --- |
| `MAV_1_CONFIG` | 0 (Disabled) | 0 | TELEM2 must not run MAVLink. Already off by default; check it |
| `UXRCE_DDS_CFG` | 102 (TELEM 2) | 0 (off) | Runs the uXRCE-DDS client on TELEM2. **Reboot** |
| `SER_TEL2_BAUD` | 921600 | 921600 | Must match `px4_baud` in drone.launch.py. Appears after `UXRCE_DDS_CFG` is set and the Pixhawk rebooted |
| `UXRCE_DDS_DOM_ID` | 0 | 0 | Must match `ROS_DOMAIN_ID` on the Pi (0 in ersds-drone.service) |
| `UXRCE_DDS_SYNCT` | 1 | 1 | Keeps PX4 and Pi timestamps in step. Leave on |

Check: in **Analyze Tools > MAVLink Console**, `uxrce_dds_client status`
shows it running on `/dev/ttyS3` (TELEM2 on the 6C). With the Pi stack running,
it shows the agent connected, and `ros2 topic list` on the Pi shows
`/fmu/out/vehicle_status_v1`.

## 2. Pi stops sending setpoints (offboard loss)

The Pi streams setpoints at 20 Hz, so 1 s is 20 missed in a row.

| Parameter | Set to | Default | Why |
| --- | --- | --- | --- |
| `COM_OF_LOSS_T` | 1.0 s | 1.0 | How long without setpoints before PX4 reacts |
| `COM_OBL_RC_ACT` | 3 (Return) | 0 (Position) | If the Pi crashes or its cable comes loose, the drone comes home on its own. The pilot can still take over with the mode switch |

## 3. Battery

First set up the battery in **Vehicle Setup > Power**: the cell count, and
calibrate the voltage with a multimeter on a charged pack. The 6C's defaults
(`BAT1_V_DIV` 18.1, `BAT1_A_PER_V` 36.37) match the Holybro PM02 power module;
calibration fine-tunes them. Our 30% return is only as good as PX4's percentage.

| Parameter | Set to | Default | Why |
| --- | --- | --- | --- |
| `BAT1_N_CELLS` | Cells in series on the pack label (ours: 4S) | 0 (unknown) | Without it the percentage is wrong |
| `BAT1_CAPACITY` | mAh on the pack label (ours: 4500) | -1 (unknown) | Lets PX4 count current used, which is steadier than voltage alone |
| `BAT1_V_CHARGED` | Leave | 4.05 V | PX4's recommended value |
| `BAT1_V_EMPTY` | 3.0 V (our pack is **Li-ion**) | 3.6 V | The default suits LiPo, which drops off steeply below 3.5 V. Li-ion runs usefully down to its cutoff (often 2.5–2.75 V per cell; check the cell datasheet), so 3.6 V would call it empty with much of the pack left. Keep it at least 0.25 V above the datasheet cutoff |
| `BAT1_R_INTERNAL` | Leave | -1 (estimated in flight) | Li-ion sags more under load; PX4 corrects for it with this estimate |
| `BAT_LOW_THR` | 0.25 | 0.15 | Warning, after our 30% return has already started |
| `BAT_CRIT_THR` | 0.15 | 0.07 | Critical warning |
| `BAT_EMERGEN_THR` | 0.08 | 0.05 | Emergency warning |
| `COM_LOW_BAT_ACT` | **0 (Warning only): team decision** | 0 | PX4 only warns; it never returns or lands on its own for low battery. The Pi's 30% check (safety.yaml) is the only automatic battery reaction, and only while the Pi is flying the mission. After a pilot takeover, or if the Pi is down, the pilot must watch the battery and land. 3 would add PX4 Return at critical and Land at emergency as a backup |

## 4. Return mode

| Parameter | Set to | Default | Why |
| --- | --- | --- | --- |
| `RTL_RETURN_ALT` | 30 m | **60 m** | The default is above our 50 m height limit and the 60 m geofence. Must clear the tallest obstacle at the field: raise it if trees are taller, but keep it under 50 |
| `RTL_DESCEND_ALT` | 10 m | 30 m | Height it slows down at over home before landing. Must be below `RTL_RETURN_ALT` |
| `RTL_TYPE` | 0 | 0 | Straight back to home (where it armed) |
| `RTL_CONE_ANG` | Leave | 45° | Close to home it climbs less than `RTL_RETURN_ALT` |

## 5. Geofence (PX4's own backup limits)

Home is where the drone armed, the same point our mission uses.

| Parameter | Set to | Default | Why |
| --- | --- | --- | --- |
| `GF_MAX_HOR_DIST` | 120 m | 0 (off) | 20 m beyond our 100 m |
| `GF_MAX_VER_DIST` | 60 m | 0 (off) | 10 m above our 50 m |
| `GF_ACTION` | 3 (Return) | 2 (Hold) | |

## 6. RC and links

| Parameter | Set to | Default | Why |
| --- | --- | --- | --- |
| `NAV_RCL_ACT` | 2 (Return) | 2 | RC lost → Return |
| `COM_RCL_EXCEPT` | 0 for test flights | 0 | **Team decision.** 0: losing RC also ends a Pi mission (safest while the pilot is in range). 4 (Offboard bit): the Pi mission continues without RC, needed only if searches go beyond RC range |
| `COM_RC_OVERRIDE` | 1 | 1 | Sticks take over in Mission/Return/Hold, but **not in Offboard**: there, the pilot takes over with the mode switch. 3 also lets the sticks take over in Offboard |
| `NAV_DLL_ACT` | 0 (Disabled) | 0 | No ground-station link in the search area; losing it must not end the flight |
| `COM_DISARM_LAND` | 2 s | 2 | Disarms after landing. mission_manager sends its own disarm 5 s later as a backup |

### RC switches

Set up in **Vehicle Setup > Flight Modes** (or `COM_FLTMODE1`–`6` with
`RC_MAP_FLTMODE`, or the dedicated `RC_MAP_OFFB_SW` and `RC_MAP_KILL_SW`).

- **Offboard** on one switch position; the other position(s) **Position** mode,
  so flipping out of Offboard leaves the drone holding still.
- **Kill switch** on a separate switch, tested on the ground.
- Arm in Position, then flip to Offboard: the mission starts as soon as the
  drone is armed, in Offboard and on the ground, in either order.

## 7. Logging (optional)

| Parameter | Set to | Default | Why |
| --- | --- | --- | --- |
| `SDLOG_MODE` | 0 (armed until disarm): team decision | 0 | 1 (from boot until disarm) would also log why it refused to arm or switch mode |

## Values set on our Pixhawk

From `FlightReady_Parameters.params` (PX4 v1.17.0, commit d6f12ad). Fill in "By", and update this table and that file together after any change.

| Parameter | Value | Date | By |
| --- | --- | --- | --- |
| `MAV_1_CONFIG` | 0 (Disabled) | 2026-12-02 | |
| `UXRCE_DDS_CFG` | 102 (TELEM 2) | 2026-12-02 | |
| `SER_TEL2_BAUD` | 921600 | 2026-12-02 | |
| `UXRCE_DDS_DOM_ID` | 0 | 2026-12-02 | |
| `COM_OF_LOSS_T` | 1 s | 2026-12-02 | |
| `COM_OBL_RC_ACT` | 3 (Return) | 2026-12-02 | |
| `BAT1_N_CELLS` | 4 (4S) | 2026-12-02 | |
| `BAT1_CAPACITY` | 4500 mAh | 2026-12-02 | |
| `BAT1_V_EMPTY` | 3 V | 2026-12-02 | |
| `BAT_LOW_THR` | 0.25 | 2026-12-02 | |
| `BAT_CRIT_THR` | 0.15 | 2026-12-02 | |
| `BAT_EMERGEN_THR` | 0.08 | 2026-12-02 | |
| `COM_LOW_BAT_ACT` | 0 (Warning only) | 2026-12-02 | |
| `RTL_RETURN_ALT` | 30 m | 2026-12-02 | |
| `RTL_DESCEND_ALT` | 10 m | 2026-12-02 | |
| `RTL_CONE_ANG` | 45° | 2026-12-02 | |
| `GF_MAX_HOR_DIST` | 120 m | 2026-12-02 | |
| `GF_MAX_VER_DIST` | 60 m | 2026-12-02 | |
| `GF_ACTION` | 3 (Return) | 2026-12-02 | |
| `NAV_RCL_ACT` | 2 (Return) | 2026-12-02 | |
| `COM_RCL_EXCEPT` | 0 | 2026-12-02 | |
| `NAV_DLL_ACT` | 0 (Disabled) | 2026-12-02 | |
| `SDLOG_MODE` | 0 (armed until disarm) | 2026-12-02 | |

| RC switch | Channel | Positions |
| --- | --- | --- |
| Flight mode (`RC_MAP_FLTMODE`) | 5 | **Top: Position. Middle: Offboard. Bottom: Return** (changed 2026-12-02 so a takeover is one notch, Offboard → Position). Position → Return passes through Offboard for a moment: harmless in the air, but on the ground while armed it starts and ends a mission, so the stack must be restarted |
| Kill (`RC_MAP_KILL_SW`) | 6 | |
