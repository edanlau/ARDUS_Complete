import { MapContainer, TileLayer, Marker, Polyline, Polygon, Circle, CircleMarker, Tooltip, ImageOverlay, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import { useEffect, useMemo, useRef } from 'react';
import { SENSOR_COLOR, SENSOR_LABEL } from '../lib/ersds.js';
import { fromEnu } from '../lib/geo.js';
import { fmtAge } from '../lib/format.js';

const droneIcon = (heading, stale) =>
  L.divIcon({
    className: 'drone-icon',
    html: `<div class="${stale ? 'stale' : ''}" style="transform: rotate(${heading}deg)"><svg viewBox="0 0 24 24" width="30" height="30"><path d="M12 2 L19 20 L12 16 L5 20 Z" fill="${stale ? '#64748b' : '#38bdf8'}" stroke="#0b1220" stroke-width="1.5"/></svg></div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });

const pinIcon = (cls, text) => L.divIcon({ className: 'pin-icon', html: `<div class="${cls}">${text}</div>`, iconSize: [24, 24], iconAnchor: [12, 12] });
const homeIcon = pinIcon('home-pin', 'H');
const dropIcon = pinIcon('drop-pin', '⬇');

function ClickHandler({ onClick }) {
  useMapEvents({ click: (e) => onClick?.({ lat: e.latlng.lat, lon: e.latlng.lng }) });
  return null;
}

function Follow({ pos, follow }) {
  const map = useMap();
  useEffect(() => {
    if (follow && pos) map.panTo([pos.lat, pos.lon], { animate: true });
  }, [follow, pos?.lat, pos?.lon, map]);
  return null;
}

function FitTo({ points, trigger }) {
  const map = useMap();
  const done = useRef(null);
  useEffect(() => {
    if (trigger && points?.length > 1 && done.current !== trigger) {
      map.fitBounds(points.map((p) => [p.lat, p.lon]), { padding: [40, 40], maxZoom: 19 });
      done.current = trigger;
    }
  }, [trigger, points, map]);
  return null;
}

/** OccupancyGrid-style coverage (FLIGHT_FILE_FORMAT.md) drawn as one image overlay. */
function CoverageOverlay({ coverage }) {
  const overlay = useMemo(() => {
    if (!coverage?.data?.length) return null;
    const { width, height, resolution_m: res, data } = coverage;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(width, height);
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const v = data[row * width + col];
        const o = ((height - 1 - row) * width + col) * 4; // row 0 is the southern edge
        if (v >= 50) img.data.set([52, 211, 153, 120], o);
        else if (v >= 0) img.data.set([251, 191, 36, 70], o);
      }
    }
    ctx.putImageData(img, 0, 0);
    const sw = { lat: coverage.origin.latitude, lon: coverage.origin.longitude };
    const ne = fromEnu(sw, { x: width * res, y: height * res });
    return { url: canvas.toDataURL(), bounds: [[sw.lat, sw.lon], [ne.lat, ne.lon]] };
  }, [coverage]);
  if (!overlay) return null;
  return <ImageOverlay url={overlay.url} bounds={overlay.bounds} className="coverage-overlay" />;
}

export default function MapView({
  center,
  drone, // { lat, lon, heading, stale, ageMs }
  home,
  track = [],
  area = [],
  waypoints = [],
  activeWp,
  drop,
  targets = [],
  coverage,
  onMapClick,
  onSelectTarget,
  selectedTargetId,
  follow,
  fitKey,
  fitPoints,
  editing,
}) {
  const path = track.map((p) => [p.lat, p.lon]);
  const wpLine = waypoints.map((p) => [p.lat, p.lon]);

  return (
    <MapContainer center={[center.lat, center.lon]} zoom={18} maxZoom={21} className={`map ${editing ? 'editing' : ''}`}>
      {/* Tiles come from our server, which caches them for offline use (NF2). */}
      <TileLayer attribution="&copy; Esri, Maxar, Earthstar Geographics" url="/tiles/{z}/{x}/{y}" maxNativeZoom={19} maxZoom={21} />
      <ClickHandler onClick={onMapClick} />
      <Follow pos={drone} follow={follow} />
      <FitTo points={fitPoints} trigger={fitKey} />

      {coverage && <CoverageOverlay coverage={coverage} />}
      {area.length >= 2 && (
        <Polygon positions={area.map((p) => [p.lat, p.lon])} pathOptions={{ color: '#fbbf24', weight: 2, dashArray: '6 6', fillOpacity: editing ? 0.12 : 0.04 }} />
      )}
      {editing && area.map((p, i) => <CircleMarker key={`c${i}`} center={[p.lat, p.lon]} radius={5} pathOptions={{ color: '#fbbf24', fillOpacity: 1 }} />)}
      {wpLine.length > 1 && <Polyline positions={wpLine} pathOptions={{ color: '#fde68a', weight: 1.5, opacity: 0.8 }} />}
      {activeWp != null && waypoints[activeWp] && (
        <CircleMarker center={[waypoints[activeWp].lat, waypoints[activeWp].lon]} radius={7} pathOptions={{ color: '#38bdf8', weight: 3, fillOpacity: 0 }}>
          <Tooltip>Waypoint {activeWp + 1}</Tooltip>
        </CircleMarker>
      )}
      {path.length > 1 && <Polyline positions={path} pathOptions={{ color: '#38bdf8', weight: 3 }} />}

      {home && <Marker position={[home.lat, home.lon]} icon={homeIcon}><Tooltip>Home</Tooltip></Marker>}
      {drop && <Marker position={[drop.lat, drop.lon]} icon={dropIcon}><Tooltip>{drop.label || 'Payload drop point'}</Tooltip></Marker>}

      {targets.map((t) => (
        <Circle key={`u${t.id}`} center={[t.latitude, t.longitude]} radius={Math.max(1, t.position_uncertainty_m || 0)} pathOptions={{ color: SENSOR_COLOR[t.sensors], weight: 1, fillOpacity: 0.15 }} />
      ))}
      {targets.map((t) => (
        <CircleMarker
          key={`t${t.id}`}
          center={[t.latitude, t.longitude]}
          radius={selectedTargetId === t.id ? 10 : 7}
          pathOptions={{ color: '#0b1220', weight: 2, fillColor: SENSOR_COLOR[t.sensors], fillOpacity: 0.95 }}
          eventHandlers={{ click: () => onSelectTarget?.(t) }}
        >
          <Tooltip direction="top">
            T{t.id} · {SENSOR_LABEL[t.sensors]} · {Math.round(t.confidence * 100)} % · ±{(t.position_uncertainty_m ?? 0).toFixed(1)} m
          </Tooltip>
        </CircleMarker>
      ))}

      {drone && (
        <Marker position={[drone.lat, drone.lon]} icon={droneIcon(drone.heading || 0, drone.stale)} zIndexOffset={1000}>
          {drone.stale && (
            <Tooltip permanent direction="bottom" className="stale-tip">
              Last known position · {fmtAge(drone.ageMs)}
            </Tooltip>
          )}
        </Marker>
      )}
    </MapContainer>
  );
}
