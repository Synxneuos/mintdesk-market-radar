// Is the floor-touch estimate honest? Back-test it on real Coingecko history.
// For every market below and every 6 hours over the last 60 days:
//   1. take the 7-day realized volatility from the 168 hourly prices before that moment (same maths as the live radar)
//   2. put a floor k typical-day moves below the price (a long) and above it (a short), for k = 0.5 ... 2.5
//   3. predict the chance of touching it within 24h (same touchProb as the live radar), then check the next 24 hourly prices
// Writes docs/calibration.md. Run: npm run calibrate (a key in .env makes it faster; the public API works but is slow).
import '../src/env.js';
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { realizedVol, touchProb } from '../src/radar.js';

const KEY = (process.env.COINGECKO_API_KEY || '').trim();
const PLAN = KEY ? (process.env.COINGECKO_PLAN || 'pro').toLowerCase() : 'public';
const BASE = PLAN === 'pro' ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
const HEAD = KEY ? { [PLAN === 'pro' ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key']: KEY } : {};
const GAP = KEY ? 300 : 9000;
const DAYS = 60;
const SET = {
  BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', HYPE: 'hyperliquid', XRP: 'ripple', DOGE: 'dogecoin', JUP: 'jupiter-exchange-solana', kBONK: 'bonk', PUMP: 'pump-fun',
  TSLA: 'tesla-xstock', NVDA: 'nvidia-xstock', AAPL: 'apple-xstock', COIN: 'coinbase-xstock', MSTR: 'microstrategy-xstock', SPY: 'sp500-xstock', GOLD: 'tether-gold',
};
const KS = [0.5, 1, 1.5, 2, 2.5, 3, 4];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CACHE = new URL('../.snap/', import.meta.url); // git-ignored; lets a slow public-API run resume
async function history(id) {
  try { return JSON.parse(readFileSync(new URL(`hist-${id}.json`, CACHE))); } catch {}
  const p = await fetchHistory(id);
  try { mkdirSync(CACHE, { recursive: true }); writeFileSync(new URL(`hist-${id}.json`, CACHE), JSON.stringify(p)); } catch {}
  return p;
}
async function fetchHistory(id) {
  for (let a = 0; a < 4; a++) {
    const r = await fetch(`${BASE}/coins/${id}/market_chart?vs_currency=usd&days=${DAYS}`, { headers: HEAD, signal: AbortSignal.timeout(20000) });
    if (r.ok) return (await r.json()).prices;
    if (r.status !== 429) throw new Error(`${id} ${r.status}`);
    await sleep(30000);
  }
  throw new Error(`${id} rate limited`);
}

const agg = Object.fromEntries(KS.map((k) => [k, { pred: 0, hit: 0, n: 0 }]));
const per = [];
for (const [sym, id] of Object.entries(SET)) {
  let p;
  let cached = false;
  try { readFileSync(new URL(`hist-${id}.json`, CACHE)); cached = true; } catch {}
  try { p = await history(id); } catch (e) { console.error('skip', sym, e.message); continue; }
  if (!cached) await sleep(GAP);
  if (process.env.FETCH_ONLY) { console.log('fetched', sym); continue; }
  const row = { sym, n: 0, pred: 0, hit: 0 };
  for (let t = 168; t + 24 < p.length; t += 6) {
    const v = realizedVol(p.slice(t - 168, t + 1));
    if (!v) continue;
    const px0 = p[t][1]; const next = p.slice(t + 1, t + 25).map((x) => x[1]);
    const lo = Math.min(...next), hi = Math.max(...next);
    for (const k of KS) {
      const move = k * v.daily; const pr = touchProb(move, v.daily);
      const longHit = lo <= px0 * (1 - move) ? 1 : 0, shortHit = hi >= px0 * (1 + move) ? 1 : 0;
      agg[k].pred += 2 * pr; agg[k].hit += longHit + shortHit; agg[k].n += 2;
      if (k === 1) { row.pred += 2 * pr; row.hit += longHit + shortHit; row.n += 2; }
    }
  }
  per.push(row);
  console.log(sym, row.n, (row.hit / row.n * 100).toFixed(1) + '%');
}

const pc = (x) => (x * 100).toFixed(1) + '%';
let md = `# Calibration of the floor-touch estimate\n\nGenerated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC by \`npm run calibrate\` from Coingecko \`/coins/{id}/market_chart\` (last ${DAYS} days, hourly prices).\n\n`;
md += `Method: every 6 hours, 7-day realized volatility from the previous 168 hourly prices (the live radar's maths), a floor placed k typical-day moves away on both sides, the predicted chance to touch it within 24h (the live radar's formula), then the next 24 hourly prices checked. ${per.length} markets: ${per.map((r) => r.sym).join(', ')}.\n\n`;
md += `| Floor distance | Predicted touch rate | Actual touch rate | Checks |\n|---|---|---|---|\n`;
for (const k of KS) md += `| ${k}σ | ${pc(agg[k].pred / agg[k].n)} | ${pc(agg[k].hit / agg[k].n)} | ${agg[k].n} |\n`;
md += `\nAt 1σ, by market:\n\n| Market | Predicted | Actual | Checks |\n|---|---|---|---|\n`;
for (const r of per) md += `| ${r.sym} | ${pc(r.pred / r.n)} | ${pc(r.hit / r.n)} | ${r.n} |\n`;
md += `\nNotes: hourly closes miss touches that happen inside an hour, so the actual rate here is a floor on the true rate. Stock tokens trade 24/7 on Solana but their reference market does not, which flattens weekends. Where actual runs above predicted, the radar is too optimistic and a trader should read its number as a minimum.\n`;
md += `\nWhat the radar does with this: it shows the higher of the model and this back-test (\`touchProbSafe\` in \`src/radar.js\`), so the far floors, where real markets touch more often than a random walk says, are not understated. The table it uses:\n\n\`\`\`js\nexport const CALIBRATION = ${JSON.stringify(KS.map((k) => [k, +(agg[k].hit / agg[k].n).toFixed(4)]))};\n\`\`\`\n`;
writeFileSync(new URL('../docs/calibration.md', import.meta.url), md);
console.log(md);
