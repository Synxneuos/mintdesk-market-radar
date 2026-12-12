// Market Radar: a pre-trade risk view for every Phoenix market, built on Coingecko data.
//  - spot reference (price, 24h range, volume) from /coins/markets
//  - 7-day realized volatility from /coins/{id}/market_chart (hourly closes)
//  - cross-venue perps (basis, funding, open interest) from /derivatives
//  - the asset's SPL token on Solana (/coins/{id}) and its live Solana DEX price, liquidity and top pool (onchain endpoints)
// The API key is read from the COINGECKO_API_KEY environment variable only. It is never logged or sent to the browser.
import { CG_IDS, PRICE_MULT, PERP_INDEX, MAX_GAP } from './cgmap.js';

// Market source: anything with get(symbol) and list() returning Phoenix markets ({ coin, display, name, category, mark, mid, funding }).
let market = { get: () => null, list: () => [] };
export function setMarketSource(src) { market = src; }

const KEY = (process.env.COINGECKO_API_KEY || '').trim();
const PLAN = KEY ? (process.env.COINGECKO_PLAN || 'pro').toLowerCase() : 'public'; // pro (paid plans, incl. Analyst) | demo; no key -> public API
const BASE = process.env.COINGECKO_API_BASE || (PLAN === 'pro' ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3');
const HEADERS = { accept: 'application/json', ...(KEY && PLAN === 'pro' ? { 'x-cg-pro-api-key': KEY } : {}), ...(KEY && PLAN === 'demo' ? { 'x-cg-demo-api-key': KEY } : {}) };
const GAP_MS = PLAN === 'pro' ? 150 : PLAN === 'demo' ? 2200 : 6000; // spacing between calls, so the public tier stays inside its rate limit
const TTL = { spot: PLAN === 'pro' ? 60e3 : 180e3, vol: 30 * 60e3, perps: 5 * 60e3, mint: 24 * 3600e3, dex: 2 * 60e3, pool: 10 * 60e3 };

// ---------- pure math (unit tested) ----------
export function median(xs) {
  const a = xs.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const h = a.length >> 1;
  return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2;
}

/** prices: [[ts, px], ...] at roughly even spacing. Returns realized volatility of log returns. */
export function realizedVol(prices) {
  const p = (prices || []).filter((x) => Array.isArray(x) && x[1] > 0);
  if (p.length < 24) return null;
  const r = [];
  for (let i = 1; i < p.length; i++) r.push(Math.log(p[i][1] / p[i - 1][1]));
  const mean = r.reduce((s, x) => s + x, 0) / r.length;
  const varr = r.reduce((s, x) => s + (x - mean) ** 2, 0) / (r.length - 1);
  const stepH = (p[p.length - 1][0] - p[0][0]) / (p.length - 1) / 3600e3; // hours per sample
  if (!(stepH > 0)) return null;
  const perHour = Math.sqrt(varr / stepH);
  return { hourly: perHour, daily: perHour * Math.sqrt(24), annual: perHour * Math.sqrt(24 * 365), samples: p.length, from: p[0][0], to: p[p.length - 1][0] };
}

// Abramowitz-Stegun normal CDF
export function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp((-x * x) / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}

/** Chance that a driftless random walk with daily vol sigmaDay touches a level movePct away within `days`. Reflection principle. */
export function touchProb(movePct, sigmaDay, days = 1) {
  if (!(movePct > 0) || !(sigmaDay > 0)) return movePct <= 0 ? 1 : null;
  const k = movePct / (sigmaDay * Math.sqrt(days));
  return Math.min(1, 2 * (1 - normCdf(k)));
}

// Back-test of touchProb on 60 days of hourly Coingecko prices, 16 markets, 6,682 checks per distance (docs/calibration.md,
// npm run calibrate in github.com/Synxneuos/mintdesk-market-radar). [floor distance in typical-day moves, share that touched in 24h]
export const CALIBRATION = [[0.5, 0.4524], [1, 0.2169], [1.5, 0.1097], [2, 0.06], [2.5, 0.0352], [3, 0.0221], [4, 0.0081]];
export function empiricalTouch(k, table = CALIBRATION) {
  if (!(k > 0)) return 1;
  if (k <= table[0][0]) return null; // closer than the table: the model is already the higher number
  for (let i = 1; i < table.length; i++) {
    const [k0, p0] = table[i - 1], [k1, p1] = table[i];
    if (k <= k1) return Math.exp(Math.log(p0) + ((k - k0) / (k1 - k0)) * (Math.log(p1) - Math.log(p0)));
  }
  const [kl, pl] = table[table.length - 1], [kp, pp] = table[table.length - 2];
  return Math.exp(Math.log(pl) + ((k - kl) / (kl - kp)) * (Math.log(pl) - Math.log(pp))); // keep the last slope
}
/** What the radar shows: the higher of the random-walk model and the back-test, so tail risk is never understated. */
export function touchProbSafe(movePct, sigmaDay) {
  const m = touchProb(movePct, sigmaDay);
  if (m === null) return null;
  const e = empiricalTouch(movePct / sigmaDay);
  return e === null ? m : Math.max(m, e);
}

/** Is the Coingecko reference close enough to the Phoenix mark to be the same asset? */
export function gapOf(phoenixPx, cgPx, mult = 1) {
  if (!(phoenixPx > 0) || !(cgPx > 0)) return null;
  return phoenixPx / (cgPx * mult) - 1;
}
export const matchOk = (gap) => gap !== null && Math.abs(gap) <= MAX_GAP;

// ---------- Coingecko client ----------
let lastCall = 0; let chain = Promise.resolve();
function cg(path) {
  const run = async () => {
    const wait = lastCall + GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
    const r = await fetch(BASE + path, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`Coingecko ${path.split('?')[0]} ${r.status}`); // path only, never headers
    return r.json();
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}

const cache = { spot: { ts: 0, data: new Map(), p: null }, perps: { ts: 0, data: [], p: null }, vol: new Map(), mint: new Map(), dex: { ts: 0, data: new Map(), p: null }, pool: new Map() };

async function spot() {
  const c = cache.spot;
  if (Date.now() - c.ts < TTL.spot) return c.data;
  if (!c.p) {
    const ids = [...new Set(Object.values(CG_IDS))].join(',');
    c.p = cg(`/coins/markets?vs_currency=usd&per_page=250&price_change_percentage=1h,24h,7d&ids=${ids}`)
      .then((list) => { c.data = new Map(list.map((x) => [x.id, x])); c.ts = Date.now(); })
      .catch((e) => { console.error('[radar] spot', e.message); c.ts = Date.now() - TTL.spot + 30e3; })
      .finally(() => { c.p = null; });
  }
  await c.p;
  return c.data;
}

async function perps() {
  const c = cache.perps;
  if (Date.now() - c.ts < TTL.perps) return c.data;
  if (!c.p) {
    c.p = cg('/derivatives')
      .then((list) => { c.data = Array.isArray(list) ? list.filter((x) => x.contract_type === 'perpetual') : []; c.ts = Date.now(); })
      .catch((e) => { console.error('[radar] perps', e.message); c.ts = Date.now() - TTL.perps + 60e3; })
      .finally(() => { c.p = null; });
  }
  await c.p;
  return c.data;
}

async function vol(id) {
  let c = cache.vol.get(id);
  if (c && Date.now() - c.ts < TTL.vol) return c.data;
  if (!c) { c = { ts: 0, data: null, p: null }; cache.vol.set(id, c); }
  if (!c.p) {
    c.p = cg(`/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=7`)
      .then((r) => { c.data = realizedVol(r?.prices); c.ts = Date.now(); })
      .catch((e) => { console.error('[radar] vol', id, e.message); c.ts = Date.now() - TTL.vol + 60e3; }) // retry in a minute
      .finally(() => { c.p = null; });
  }
  await c.p;
  return c.data;
}

/** The asset's SPL mint on Solana, if Coingecko lists one (xStocks, PreStocks, SOL ecosystem tokens). */
async function solanaMint(id) {
  let c = cache.mint.get(id);
  if (c && Date.now() - c.ts < TTL.mint) return c.data;
  if (!c) { c = { ts: 0, data: null, p: null }; cache.mint.set(id, c); }
  if (!c.p) {
    c.p = cg(`/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`)
      .then((r) => { const a = r?.platforms?.solana || r?.detail_platforms?.solana?.contract_address || null; c.data = a && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a) ? a : (id === 'solana' ? 'So11111111111111111111111111111111111111112' : null); c.ts = Date.now(); })
      .catch((e) => { console.error('[radar] mint', id, e.message); c.ts = Date.now() - TTL.mint + 10 * 60e3; })
      .finally(() => { c.p = null; });
  }
  await c.p;
  return c.data;
}

// Solana DEX prices for every known SPL mint, up to 100 per call (onchain endpoints need an API key).
async function dexPrices() {
  const c = cache.dex;
  if (!KEY || Date.now() - c.ts < TTL.dex) return c.data;
  if (!c.p) {
    const mints = [...new Set([...cache.mint.values()].map((x) => x.data).filter(Boolean))];
    c.p = (async () => {
      const out = new Map();
      for (let i = 0; i < mints.length; i += 100) {
        const r = await cg(`/onchain/simple/networks/solana/token_price/${mints.slice(i, i + 100).join(',')}?include_24hr_vol=true&include_total_reserve_in_usd=true&include_24hr_price_change=true`);
        const a = r?.data?.attributes || {};
        for (const [addr, px] of Object.entries(a.token_prices || {})) {
          const price = Number(px);
          if (price > 0) out.set(addr, { price, volume24h: Number(a.h24_volume_usd?.[addr]) || 0, reserveUsd: Number(a.total_reserve_in_usd?.[addr]) || 0, change24h: a.h24_price_change_percentage?.[addr] != null ? Number(a.h24_price_change_percentage[addr]) : null });
        }
      }
      c.data = out; c.ts = Date.now();
    })().catch((e) => { console.error('[radar] dex', e.message); c.ts = Date.now() - TTL.dex + 30e3; }).finally(() => { c.p = null; });
  }
  await c.p;
  return c.data;
}

// Deepest Solana pool for one mint (name, DEX, address, liquidity).
async function topPool(mint) {
  if (!KEY) return null;
  let c = cache.pool.get(mint);
  if (c && Date.now() - c.ts < TTL.pool) return c.data;
  if (!c) { c = { ts: 0, data: null, p: null }; cache.pool.set(mint, c); }
  if (!c.p) {
    c.p = cg(`/onchain/networks/solana/tokens/${mint}/pools?page=1`)
      .then((r) => {
        const best = (r?.data || []).map((x) => ({ name: x.attributes?.name, address: x.attributes?.address, dex: x.relationships?.dex?.data?.id || null, reserveUsd: Number(x.attributes?.reserve_in_usd) || 0, volume24h: Number(x.attributes?.volume_usd?.h24) || 0 }))
          .sort((a, b) => b.reserveUsd - a.reserveUsd)[0] || null;
        c.data = best; c.ts = Date.now();
      })
      .catch((e) => { console.error('[radar] pool', e.message); c.ts = Date.now() - TTL.pool + 60e3; })
      .finally(() => { c.p = null; });
  }
  await c.p;
  return c.data;
}

/** With an API key, look up every SPL mint once a day in the background, so the board can show Solana DEX prices for all markets. */
let warming = false;
export async function warmMints() {
  if (!KEY || warming) return;
  warming = true;
  try { for (const id of new Set(Object.values(CG_IDS))) await solanaMint(id).catch(() => {}); await dexPrices(); } finally { warming = false; }
}
/** With an API key, keep 7-day volatility warm for every matched market (about 95 calls per 30 min), so the board's "Typical day" column is full. */
let warmingVol = false;
export async function warmVol() {
  if (!KEY || warmingVol) return;
  warmingVol = true;
  try {
    const spots = await spot();
    for (const m of market.list()) {
      const id = CG_IDS[m.coin]; const s = id ? spots.get(id) : null;
      if (s && matchOk(gapOf(m.mark ?? m.mid, s.current_price, PRICE_MULT[m.coin] || 1))) await vol(id).catch(() => {});
    }
  } finally { warmingVol = false; }
}
if (KEY) {
  setTimeout(() => warmMints().then(() => warmVol()), 5000).unref?.();
  setInterval(() => warmMints(), TTL.mint).unref?.();
  setInterval(() => warmVol(), TTL.vol - 60e3).unref?.();
}

export function dexView(mint, dex, mark, mult) {
  const d = mint ? dex.get(mint) : null;
  if (!d) return null;
  const gap = gapOf(mark, d.price, mult);
  // A stale or near-empty pool can print any price (seen live: an xStock pool 88% off with $3K in it), so the same 15% guard applies.
  return { price: d.price * mult, gapPct: gap === null ? null : gap * 100, matched: matchOk(gap), reserveUsd: d.reserveUsd, volume24h: d.volume24h, change24h: d.change24h, thin: d.reserveUsd < 10_000 };
}

function perpView(coin, cgId, list) {
  const idx = PERP_INDEX[coin] || coin.toUpperCase();
  const crypto = market.get(coin)?.category === 'crypto';
  const rows = list.filter((x) => String(x.index_id).toUpperCase() === idx && (crypto ? (!x.coin_id || x.coin_id === cgId) : !x.coin_id));
  if (!rows.length) return null;
  const hl = rows.find((x) => /hyperliquid/i.test(x.market));
  const top = [...rows].sort((a, b) => (b.open_interest || 0) - (a.open_interest || 0)).slice(0, 5)
    .map((x) => ({ venue: x.market, fundingPct: x.funding_rate, basisPct: x.basis, openInterest: x.open_interest || 0, volume24h: x.volume_24h || 0 }));
  return {
    venues: rows.length,
    medianBasisPct: median(rows.map((x) => x.basis)),
    medianFundingPct: median(rows.map((x) => x.funding_rate)),
    hyperliquidFundingPctHour: hl ? hl.funding_rate : null, // Hyperliquid reports hourly funding, like Phoenix
    openInterest: rows.reduce((s, x) => s + (x.open_interest || 0), 0),
    top,
  };
}

/** Full radar for one Phoenix market. */
export async function radar(coin) {
  const m = market.get(coin);
  if (!m) return null;
  const id = CG_IDS[coin] || null;
  const mult = PRICE_MULT[coin] || 1;
  const [spots, pl] = await Promise.all([spot(), perps()]);
  const s = id ? spots.get(id) : null;
  const mark = m.mark ?? m.mid ?? null;
  const gap = s ? gapOf(mark, s.current_price, mult) : null;
  const ok = !!s && matchOk(gap);
  const [v, mint] = ok ? await Promise.all([vol(id), solanaMint(id)]) : [null, null];
  const [dex, pool] = mint ? await Promise.all([dexPrices(), topPool(mint)]) : [new Map(), null];
  return {
    coin, display: m.display, name: m.name, category: m.category,
    source: 'Coingecko', plan: PLAN, updatedAt: Date.now(), calibration: CALIBRATION,
    phoenix: { mark, funding: m.funding, fundingPctHour: Number.isFinite(m.funding) ? m.funding * 100 : null, fundingPct8h: Number.isFinite(m.funding) ? m.funding * 8 * 100 : null, dayVolume: m.dayVolume, openInterest: m.openInterest },
    spot: s ? {
      id, symbol: s.symbol, name: s.name, matched: ok, gapPct: gap === null ? null : gap * 100, mult,
      price: s.current_price * mult, high24h: s.high_24h * mult, low24h: s.low_24h * mult,
      change1h: s.price_change_percentage_1h_in_currency ?? null, change24h: s.price_change_percentage_24h ?? null, change7d: s.price_change_percentage_7d_in_currency ?? null,
      volume24h: s.total_volume, marketCap: s.market_cap, thin: (s.total_volume || 0) < 50_000, lastUpdated: s.last_updated, solanaMint: mint,
    } : null,
    vol: v,
    solanaDex: mint ? { ...(dexView(mint, dex, mark, mult) || {}), mint, pool } : null,
    perps: perpView(coin, id, pl),
  };
}

/** Light board for all markets: spot + perps only (no per-coin history calls). */
export async function board() {
  const [spots, pl, dex] = await Promise.all([spot(), perps(), dexPrices()]);
  return market.list().map((m) => {
    const id = CG_IDS[m.coin]; const s = id ? spots.get(id) : null; const mult = PRICE_MULT[m.coin] || 1;
    const mark = m.mark ?? m.mid ?? null; const gap = s ? gapOf(mark, s.current_price, mult) : null;
    const v = id ? cache.vol.get(id)?.data : null; const mint = id ? cache.mint.get(id)?.data : null;
    const p = perpView(m.coin, id, pl);
    const dv = dexView(mint, dex, mark, mult);
    return {
      coin: m.coin, display: m.display, category: m.category, mark, fundingPct8h: Number.isFinite(m.funding) ? m.funding * 8 * 100 : null,
      cgId: s ? id : null, solanaMint: mint || null, matched: !!s && matchOk(gap), gapPct: gap === null ? null : gap * 100,
      change24h: s?.price_change_percentage_24h ?? null, volume24h: s?.total_volume ?? null, volDailyPct: v ? v.daily * 100 : null,
      dexGapPct: dv?.matched ? dv.gapPct : null, dexReserveUsd: dv?.matched ? dv.reserveUsd : null, dexOff: !!dv && !dv.matched,
      venues: p?.venues || 0, medianBasisPct: p?.medianBasisPct ?? null, hyperliquidFundingPctHour: p?.hyperliquidFundingPctHour ?? null,
    };
  });
}

export const radarInfo = () => ({ plan: PLAN, keyed: !!KEY });
