import { useEffect, useRef, useState, useCallback } from 'react';

// WebSocket link to the Mission Control server.
// - keeps the latest telemetry, the flown track (sent as deltas) and the event log
// - reconnects automatically (T4); never sends anything on its own when the link drops
// - request(cmd, payload) resolves with the server's ack
export function useDrone() {
  const [state, setState] = useState({ snap: null, serverTime: 0, receivedAt: 0 });
  const [info, setInfo] = useState(null);
  const [events, setEvents] = useState([]);
  const [wsUp, setWsUp] = useState(false);
  const [wsDownSince, setWsDownSince] = useState(null);
  const [track, setTrack] = useState([]);
  const trackRef = useRef({ flightId: null, points: [] });
  const wsRef = useRef(null);
  const pending = useRef(new Map());
  const seq = useRef(0);
  const rtts = useRef([]);
  const [latency, setLatency] = useState(null);

  useEffect(() => {
    let stopped = false;
    let retry;
    // T2: round trip to the server every 2 s; one-way latency ~ RTT / 2.
    const ping = setInterval(() => {
      const ws = wsRef.current;
      if (ws?.readyState === 1) ws.send(JSON.stringify({ cmd: 'ping', id: `p${Date.now()}` }));
    }, 2000);

    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${location.host}/ws`);
      wsRef.current = ws;
      ws.onopen = () => {
        setWsUp(true);
        setWsDownSince(null);
      };
      ws.onclose = () => {
        setWsUp(false);
        setWsDownSince((s) => s ?? Date.now());
        for (const [, p] of pending.current) p.resolve({ ok: false, message: 'Server connection lost' });
        pending.current.clear();
        if (!stopped) retry = setTimeout(connect, 1500);
      };
      ws.onerror = () => ws.close();
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === 'hello') {
          setInfo(msg.info);
          setEvents([...msg.events].reverse());
        } else if (msg.type === 'telemetry') {
          setState({ snap: msg.data, serverTime: msg.serverTime, receivedAt: Date.now() });
          const t = msg.track;
          const cur = trackRef.current;
          if (t.from === 0 || t.flightId !== cur.flightId) {
            trackRef.current = { flightId: t.flightId, points: t.points };
            setTrack(t.points);
          } else if (t.from === cur.points.length) {
            if (t.points.length) {
              trackRef.current = { flightId: t.flightId, points: cur.points.concat(t.points) };
              setTrack(trackRef.current.points);
            }
          } else {
            ws.send(JSON.stringify({ cmd: 'resync' }));
          }
        } else if (msg.type === 'event') {
          setEvents((prev) => [msg.event, ...prev].slice(0, 300));
        } else if (msg.type === 'pong') {
          const rtt = Date.now() - Number(String(msg.id).slice(1));
          rtts.current = [...rtts.current.slice(-19), rtt];
          const sorted = [...rtts.current].sort((a, b) => a - b);
          setLatency({ medianRttMs: sorted[Math.floor(sorted.length / 2)], samples: sorted.length });
        } else if ((msg.type === 'ack' || msg.type === 'plan_preview') && pending.current.has(msg.id)) {
          pending.current.get(msg.id).resolve(msg.type === 'plan_preview' ? msg.result : msg);
          pending.current.delete(msg.id);
        }
      };
    };
    connect();
    return () => {
      stopped = true;
      clearInterval(ping);
      clearTimeout(retry);
      wsRef.current?.close();
    };
  }, []);

  const request = useCallback((cmd, payload) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1) return Promise.resolve({ ok: false, message: 'Not connected to the Mission Control server' });
    const id = `c${++seq.current}`;
    return new Promise((resolve) => {
      pending.current.set(id, { resolve });
      ws.send(JSON.stringify({ id, cmd, payload }));
      setTimeout(() => {
        if (pending.current.has(id)) {
          pending.current.delete(id);
          resolve({ ok: false, message: 'No answer from the server (timeout)' });
        }
      }, 8000);
    });
  }, []);

  return { ...state, info, events, wsUp, wsDownSince, track, request, latency };
}

/** Re-render every `ms` so data ages keep counting up even when nothing arrives. */
export function useNow(ms = 500) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}
