import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import './App.css';
import { useDrone, useNow } from './useDrone.js';
import MapView from './components/MapView.jsx';
import { Header, LinkBanner, EmergencyBar } from './components/Header.jsx';
import { PlanPanel } from './components/PlanPanel.jsx';
import { PreflightPanel } from './components/PreflightPanel.jsx';
import { LivePanel } from './components/LivePanel.jsx';
import { TelemetryPanel } from './components/TelemetryPanel.jsx';
import { ReviewPanel } from './components/ReviewPanel.jsx';
import { makeAgeOf, fmtClock } from './lib/format.js';
import { preflightChecks } from './lib/preflight.js';
import { sameAsUploaded, groundPhase } from './lib/plan.js';

const TABS = [
  ['plan', '1 · Plan'],
  ['preflight', '2 · Pre-flight'],
  ['live', '3 · Live'],
  ['review', '4 · Review'],
];
const PLAN_KEY = 'ardus.plan.v1';

function loadPlan() {
  try {
    return JSON.parse(localStorage.getItem(PLAN_KEY));
  } catch {
    return null;
  }
}

export default function App() {
  const { snap, serverTime, receivedAt, info, events, wsUp, wsDownSince, track, request, latency } = useDrone();
  const now = useNow(500);
  const [tab, setTabState] = useState(() => (TABS.some(([id]) => `#${id}` === location.hash) ? location.hash.slice(1) : 'live'));
  const setTab = useCallback((id) => {
    setTabState(id);
    history.replaceState(null, '', `#${id}`);
  }, []);
  const [plan, setPlan] = useState(null);
  const [tool, setTool] = useState('area');
  const [planResult, setPlanResult] = useState(null);
  const [fieldConfirmed, setFieldConfirmed] = useState(false);
  const [follow, setFollow] = useState(true);
  const [selectedTarget, setSelectedTarget] = useState(null);
  const [flights, setFlights] = useState([]);
  const [flightDoc, setFlightDoc] = useState(null);
  const [flightErr, setFlightErr] = useState(null);
  const planSeq = useRef(0);

  // Initial plan: last one used on this device, else the area from the mission YAML.
  useEffect(() => {
    if (!info || plan) return;
    const saved = loadPlan();
    if (saved?.drop && !saved.drop.mode) saved.drop = { mode: 'point', ...saved.drop }; // older saved plans
    const m = info.ersds.mission;
    setPlan(saved || { area: info.ersds.defaultArea, altitudeM: m.search_altitude_m, overlap: m.track_overlap, drop: null });
  }, [info, plan]);
  useEffect(() => {
    if (plan) localStorage.setItem(PLAN_KEY, JSON.stringify(plan));
  }, [plan]);

  // Plan preview, recomputed by the server's planner whenever the plan changes.
  useEffect(() => {
    if (!plan || plan.area.length < 3 || !wsUp) {
      setPlanResult(null);
      return undefined;
    }
    const id = ++planSeq.current;
    const timer = setTimeout(async () => {
      const r = await request('plan_preview', { area: plan.area, altitudeM: plan.altitudeM, overlap: plan.overlap });
      if (id === planSeq.current) setPlanResult(r);
    }, 250);
    return () => clearTimeout(timer);
  }, [plan, wsUp, request, snap?.vehicle.home?.lat]);

  const refreshFlights = useCallback(() => {
    fetch('/api/flights')
      .then((r) => r.json())
      .then(setFlights)
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (tab === 'review') refreshFlights();
  }, [tab, refreshFlights]);
  const missionState = snap?.mission?.stateName;
  useEffect(() => {
    if (missionState === 'COMPLETE') refreshFlights();
  }, [missionState, refreshFlights]);

  const openFlight = (id) =>
    fetch(`/api/flights/${id}`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error || r.statusText);
        setFlightDoc(body);
        setFlightErr(null);
        setSelectedTarget(null);
      })
      .catch((e) => setFlightErr(e.message));

  // Entering Review with nothing open: open the most recent readable flight.
  const latestFlight = flights.find((f) => !f.error)?.id;
  useEffect(() => {
    if (tab === 'review' && !flightDoc && latestFlight) openFlight(latestFlight);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, latestFlight, flightDoc]);

  const ageOf = useMemo(() => makeAgeOf(serverTime, receivedAt, now), [serverTime, receivedAt, now]);

  if (!snap || !info || !plan) {
    return (
      <div className="boot">
        <div className="logo big">ARDUS</div>
        <p>{wsUp ? 'Receiving telemetry…' : 'Connecting to the Mission Control server…'}</p>
        <p className="muted">The server must be running (npm start in mission_control/).</p>
      </div>
    );
  }

  const upload = { uploaded: snap.uploaded, matches: sameAsUploaded(plan, snap.uploaded) };
  const pf = preflightChecks({ snap, info, ageOf, upload, fieldConfirmed });
  const phase = groundPhase({ missionState, plan, upload, preflightReady: pf.ready, tab });
  const running = !['IDLE', 'COMPLETE', undefined].includes(missionState);
  const pos = snap.vehicle.position;
  const posAge = ageOf(pos);
  const home = snap.vehicle.home || (info.ersds.defaultArea[0] ? { lat: info.ersds.defaultArea[0].lat, lon: info.ersds.defaultArea[0].lon } : null);
  const center = pos || home || { lat: 45.4231, lon: -75.6831 };
  const drone = pos ? { lat: pos.lat, lon: pos.lon, heading: pos.heading, stale: !wsUp || posAge > info.staleMs, ageMs: posAge } : null;

  const startMission = async () => {
    const r = await request('start_mission', { uploadId: snap.uploaded?.id });
    if (r.ok) {
      setFieldConfirmed(false); // field checks must be confirmed again before every flight
      setTab('live');
    }
    return r;
  };

  const uploadMission = () => request('upload_mission', { area: plan.area, altitudeM: plan.altitudeM, overlap: plan.overlap, drop: plan.drop });

  const onMapClick = (p) => {
    if (tab !== 'plan') return;
    if (tool === 'area') setPlan({ ...plan, area: [...plan.area, p] });
    else setPlan({ ...plan, drop: { mode: 'point', ...p } });
  };

  let mapProps;
  if (tab === 'review' && flightDoc) {
    const area = flightDoc.search_area.latitudes.map((lat, i) => ({ lat, lon: flightDoc.search_area.longitudes[i] }));
    const ftrack = flightDoc.track.map((p) => ({ lat: p.latitude, lon: p.longitude }));
    mapProps = {
      home: { lat: flightDoc.home.latitude, lon: flightDoc.home.longitude },
      area,
      track: ftrack,
      targets: flightDoc.targets,
      coverage: flightDoc.coverage,
      drop: flightDoc.payload_drop?.latitude != null ? { lat: flightDoc.payload_drop.latitude, lon: flightDoc.payload_drop.longitude, label: flightDoc.payload_drop.released ? 'Payload released here' : 'Planned drop point (not released)' } : null,
      fitKey: flightDoc.flight_dir,
      fitPoints: [...area, ...ftrack],
    };
  } else if (tab === 'plan' || tab === 'preflight') {
    mapProps = {
      drone,
      home,
      area: plan.area,
      waypoints: planResult?.ok ? planResult.waypoints : [],
      drop: plan.drop?.mode === 'point' && plan.drop.lat != null ? plan.drop : null,
      editing: tab === 'plan',
      onMapClick,
      fitKey: tab === 'preflight' && plan.area.length > 2 ? `pf-${plan.area.length}` : null,
      fitPoints: plan.area,
    };
  } else {
    mapProps = {
      drone,
      home,
      track,
      area: snap.plan?.area || [],
      waypoints: snap.plan?.waypoints || [],
      activeWp: ['TRANSIT', 'SEARCH'].includes(missionState) ? snap.mission.currentWaypoint : null,
      drop: liveDrop(snap.payload),
      targets: snap.targets.list,
      follow,
    };
  }

  const summary = flightDoc ? flights.find((f) => f.id === flightDoc.flight_dir) : null;

  return (
    <div className="app">
      <Header snap={snap} wsUp={wsUp} now={now} phase={phase} />
      <LinkBanner snap={snap} wsUp={wsUp} wsDownSince={wsDownSince} now={now} />
      <EmergencyBar snap={snap} info={info} request={request} wsUp={wsUp} />

      <nav className="tabs">
        {TABS.map(([id, label]) => (
          <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            {label}
            {id === 'preflight' && !running && <span className={`count ${pf.ready ? 'ok' : ''}`}>{pf.ready ? 'ready' : `${pf.blocking.length} to fix`}</span>}
            {id === 'live' && snap.targets.list.length > 0 && <span className="count alert">{snap.targets.list.length}</span>}
          </button>
        ))}
        <span className="tabs-right">
          {latency && wsUp && (
            <span title={`Median round trip to the Mission Control server over the last ${latency.samples} pings (T2)`}>
              UI↔server <b>{latency.medianRttMs} ms</b> RTT ·
            </span>
          )}
          Source <b>{snap.source.kind}</b>
          {info.directControl && <span className="badge amber">DIRECT CONTROL ON</span>}
        </span>
      </nav>

      <main className="layout">
        <aside className="panel left">
          {tab === 'plan' && <PlanPanel plan={plan} setPlan={setPlan} planResult={planResult} info={info} tool={tool} setTool={setTool} running={running} upload={upload} onUpload={uploadMission} />}
          {tab === 'preflight' && (
            <PreflightPanel pf={pf} snap={snap} info={info} fieldConfirmed={fieldConfirmed} setFieldConfirmed={setFieldConfirmed} onStart={startMission} />
          )}
          {tab === 'live' && (
            <LivePanel
              snap={snap}
              ageOf={ageOf}
              info={info}
              request={request}
              selectedTarget={selectedTarget}
              setSelectedTarget={setSelectedTarget}
              follow={follow}
              setFollow={setFollow}
            />
          )}
          {tab === 'review' && (
            <ReviewPanel
              flights={flights}
              flightsDir={info.flightsDir}
              doc={flightDoc}
              summary={summary}
              openFlight={openFlight}
              refresh={refreshFlights}
              selectedTarget={selectedTarget}
              setSelectedTarget={setSelectedTarget}
              error={flightErr}
            />
          )}
        </aside>

        <section className="map-wrap">
          <MapView center={center} onSelectTarget={setSelectedTarget} selectedTargetId={selectedTarget?.id} {...mapProps} />
          {tab === 'plan' && <div className="map-hint">{tool === 'area' ? 'Click to add a corner of the search area' : 'Click to place the payload drop point'}</div>}
          {tab === 'review' && flightDoc && <div className="map-hint">Review of {flightDoc.flight_dir}: green = covered, amber = missed</div>}
          {tab === 'review' && !flightDoc && <div className="map-hint">Pick a saved flight on the left</div>}
        </section>

        <aside className="panel right">
          <TelemetryPanel snap={snap} ageOf={ageOf} info={info} />
        </aside>
      </main>

      <footer className="log">
        {events.length === 0 && <span className="muted">Event log</span>}
        {events.slice(0, 60).map((e, i) => (
          <div key={`${e.t}-${i}`} className={`log-line ${e.level}`}>
            <span className="ts">{fmtClock(e.t)}</span> {e.message}
          </div>
        ))}
      </footer>
    </div>
  );
}

/** Live map: a chosen drop point is shown from the start; "first victim" only once released. */
function liveDrop(p) {
  if (!p || p.mode === 'none' || p.lat == null) return null;
  if (p.mode === 'first_target' && !p.released) return null;
  return { lat: p.lat, lon: p.lon, label: p.released ? `Payload released${p.targetId != null ? ` over T${p.targetId}` : ''}` : 'Payload drop point' };
}
