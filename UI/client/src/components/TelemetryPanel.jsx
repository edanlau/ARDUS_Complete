import { Card, Stat, Gauge, AgeTag } from './ui.jsx';
import { num, pct, fmtLatLon } from '../lib/format.js';

/** Live values, each with its age (NF3). */
export function TelemetryPanel({ snap, ageOf, info }) {
  const v = snap.vehicle;
  const s = info.staleMs;
  const hbMs = (info.ersds.safety.heartbeat_timeout_s || 2) * 1000;
  const minBat = info.ersds.safety.min_battery_percent / 100;
  const gpsFix = { 0: 'no GPS', 1: 'no fix', 2: '2D', 3: '3D', 4: 'DGPS', 5: 'RTK float', 6: 'RTK fixed' };

  return (
    <>
      <Card title="Position" ageMs={ageOf(v.position)} staleMs={s}>
        <div className="stats">
          <Stat label="Altitude" value={num(v.position?.altRel)} unit="m" />
          <Stat label="Ground speed" value={num(v.position?.groundSpeed)} unit="m/s" />
          <Stat label="Heading" value={num(v.position?.heading, 0)} unit="°" />
          <Stat label="Alt. MSL" value={num(v.position?.altMsl, 0)} unit="m" />
        </div>
        <p className="coords">{fmtLatLon(v.position?.lat, v.position?.lon)}</p>
      </Card>

      <Card title="Flight battery" ageMs={ageOf(v.battery)} staleMs={s}>
        <div className="gauge-head">
          <b>{pct(v.battery?.remaining)}</b>
          <span>{num(v.battery?.voltage, 2)} V{v.battery?.warning && v.battery.warning !== 'NONE' ? ` · ${v.battery.warning}` : ''}</span>
        </div>
        <Gauge value={v.battery?.remaining} low={minBat} warn={minBat + 0.2} />
        <p className="card-note">safety_monitor returns home below {Math.round(minBat * 100)} %</p>
      </Card>

      <Card title="GPS" ageMs={ageOf(v.gps)} staleMs={s}>
        <div className="stats">
          <Stat label="Fix" value={v.gps ? gpsFix[v.gps.fixType] ?? v.gps.fixType : '—'} />
          <Stat label="Satellites" value={v.gps?.satellites ?? '—'} />
        </div>
      </Card>

      <Card title="PX4" ageMs={ageOf(v.status)} staleMs={s}>
        <div className="stats">
          <Stat label="Mode" value={v.status?.navStateName ?? '—'} />
          <Stat label="Failsafe" value={v.status ? (v.status.failsafe ? 'ACTIVE' : 'no') : '—'} tone={v.status?.failsafe ? 'alert' : ''} />
        </div>
      </Card>

      <Card title="Compute (Pi UPS)" ageMs={snap.compute ? ageOf(snap.compute) : null} staleMs={s}>
        {snap.compute ? (
          <>
            <div className="gauge-head">
              <b>{pct(snap.compute.remaining)}</b>
              <span>CPU {num(snap.compute.cpuTempC, 0)} °C</span>
            </div>
            <Gauge value={snap.compute.remaining} />
          </>
        ) : (
          <p className="muted small">Not published yet (no topic in the repo).</p>
        )}
      </Card>

      <Card title="Perception">
        {snap.source.kind === 'mavlink' ? (
          <p className="muted small">Not visible over MAVLink.</p>
        ) : (
          <ul className="hb">
            {[
              ['Thermal camera', snap.perception.thermal],
              ['FPGA / RGB', snap.perception.rgb],
            ].map(([label, g]) => (
              <li key={label} className={ageOf(g) != null && ageOf(g) <= hbMs ? 'ok' : 'bad'}>
                <span className="hbdot" /> {label} <AgeTag ageMs={ageOf(g)} staleMs={hbMs} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      {v.environment && (
        <Card title="Environment" ageMs={ageOf(v.environment)} staleMs={s}>
          <Stat label="Ambient (baro)" value={num(v.environment.ambientTempC)} unit="°C" />
        </Card>
      )}
    </>
  );
}
