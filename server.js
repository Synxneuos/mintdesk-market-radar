// Mintdesk Market Radar, standalone. Run: npm start, then open http://localhost:8787
import './src/env.js'; // first, so the Coingecko key is set before src/radar.js reads it
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { startPhoenix, phoenix } from './src/phoenix.js';
import { radar, board, setMarketSource, radarInfo } from './src/radar.js';

const PORT = Number(process.env.PORT || 8787);
setMarketSource(phoenix);
await startPhoenix();
console.log(`[radar] Coingecko plan: ${radarInfo().plan}${radarInfo().keyed ? ' (key set)' : ' (no key, public API)'}`);

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/radar') return json(res, 200, await board());
    const m = url.pathname.match(/^\/api\/radar\/([^/]+)$/);
    if (m) { const r = await radar(decodeURIComponent(m[1])); return r ? json(res, 200, r) : json(res, 404, { error: 'Unknown market' }); }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(await readFile(new URL('./public/index.html', import.meta.url)));
    }
    json(res, 404, { error: 'Not found' });
  } catch (e) { json(res, 500, { error: e.message }); }
}).listen(PORT, () => console.log(`[radar] http://localhost:${PORT}`));
