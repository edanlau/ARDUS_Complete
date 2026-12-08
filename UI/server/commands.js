// Command policy (midterm report: the UI does not fly the drone). Enforced here,
// on the server, whatever the UI shows.
//   upload_mission, start_mission         where the source supports it (Start only runs what was uploaded)
//   rtl, land                             ENABLE_EMERGENCY_CMDS=true (default)
//   arm, disarm, takeoff, pause, resume   ENABLE_DIRECT_CONTROL=true (default false), simulator only
//   sim_link_loss                         simulator only

export const EMERGENCY = new Set(['rtl', 'land']);
export const DIRECT = new Set(['arm', 'disarm', 'takeoff', 'pause', 'resume']);
export const SIM_ONLY = new Set(['sim_link_loss']);

/** @returns {string|null} why the command is refused, or null if allowed */
export function gateCommand(cmd, { config, caps, kind }) {
  if (EMERGENCY.has(cmd)) {
    if (!config.emergencyCmds) return 'Emergency commands are disabled (ENABLE_EMERGENCY_CMDS=false)';
    if (!caps.emergency) return `${cmd} is not available with the ${kind} source`;
    return null;
  }
  if (DIRECT.has(cmd)) {
    if (!config.directControl) return 'Direct control is disabled (ENABLE_DIRECT_CONTROL=false)';
    if (!caps.direct) return `Direct control is not available with the ${kind} source`;
    return null;
  }
  if (cmd === 'start_mission' || cmd === 'upload_mission') {
    return caps.startMission ? null : `${cmd === 'start_mission' ? 'Start' : 'Upload'} mission is not available with the ${kind} source`;
  }
  if (SIM_ONLY.has(cmd)) return caps.simControls ? null : 'Simulation only';
  return `Unknown command "${cmd}"`;
}
