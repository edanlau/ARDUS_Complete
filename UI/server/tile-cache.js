// NF2 (works with no Internet): map tiles go through this server and are kept on
// disk. Tiles viewed once while online are served from the cache afterwards.
//
// To prepare a field day: open the UI while online and look at the search area
// at the zoom levels you will use. Do not bulk-download tiles: the tile providers'
// terms forbid it. See README.md ("Offline maps").

import fs from 'fs';
import path from 'path';

const MAGIC = [
  [[0xff, 0xd8, 0xff], 'image/jpeg'],
  [[0x89, 0x50, 0x4e, 0x47], 'image/png'],
];
const contentType = (buf) => MAGIC.find(([sig]) => sig.every((b, i) => buf[i] === b))?.[1] || 'application/octet-stream';

export function createTileCache({ dir, url, online }) {
  fs.mkdirSync(dir, { recursive: true });
  const stats = { hits: 0, fetched: 0, misses: 0 };

  async function handler(req, res) {
    const [z, x, y] = ['z', 'x', 'y'].map((k) => Number(req.params[k]));
    if (![z, x, y].every(Number.isInteger) || z < 0 || z > 22 || x < 0 || y < 0) return res.status(400).end();
    const file = path.join(dir, String(z), String(x), `${y}.tile`);
    if (fs.existsSync(file)) {
      stats.hits++;
      const buf = fs.readFileSync(file);
      return res.set({ 'Content-Type': contentType(buf), 'Cache-Control': 'max-age=86400', 'X-Tile-Cache': 'hit' }).send(buf);
    }
    if (!online) {
      stats.misses++;
      return res.status(404).set('X-Tile-Cache', 'offline-miss').end();
    }
    try {
      const r = await fetch(url.replace('{z}', z).replace('{x}', x).replace('{y}', y), {
        signal: AbortSignal.timeout(5000),
        headers: { 'User-Agent': 'ardus-mission-control/1.0 (offline tile cache)' },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, buf);
      stats.fetched++;
      return res.set({ 'Content-Type': contentType(buf), 'Cache-Control': 'max-age=86400', 'X-Tile-Cache': 'miss' }).send(buf);
    } catch {
      stats.misses++;
      return res.status(404).set('X-Tile-Cache', 'unavailable').end();
    }
  }

  function count() {
    let n = 0;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) walk(path.join(d, e.name));
        else if (e.name.endsWith('.tile')) n++;
      }
    };
    try {
      walk(dir);
    } catch {
      // empty cache
    }
    return n;
  }

  return { handler, stats, count };
}
