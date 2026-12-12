// Live Phoenix perps markets (Solana): market list over REST, marks and hourly funding over WebSocket. Read-only.
// Same source and parsing as the Mintdesk terminal (mintdesk.world), trimmed to what Market Radar needs.
const API = process.env.PHOENIX_API_URL || 'https://perp-api.phoenix.trade';
const WS = process.env.PHOENIX_WS_URL || 'wss://perp-api.phoenix.trade/v1/ws';

const CRYPTO_MAJOR = new Set(['BTC', 'ETH', 'SOL']);
const INDEX_ETF = new Set(['SPY', 'QQQ']);
const PRE_IPO = new Set(['ANT', 'SPCX', 'OPENAI']);
function category(x) {
  const s = x.symbol; const cls = x.metadata?.classifications || []; const asset = x.metadata?.assetClass;
  if (asset === 'crypto') return 'crypto';
  if (asset === 'commodities') return 'commodity';
  if (cls.includes('fx') || /USD$|^USD/.test(s)) return 'fx';
  if (PRE_IPO.has(s) || cls.includes('pre-ipo')) return 'preipo';
  if (INDEX_ETF.has(s) || cls.includes('index')) return 'index';
  void CRYPTO_MAJOR;
  return 'equity';
}

const markets = new Map();
let ws = null;

async function loadMeta() {
  const r = await fetch(API + '/exchange/markets', { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Phoenix markets ${r.status}`);
  for (const x of await r.json()) {
    const prev = markets.get(x.symbol);
    markets.set(x.symbol, {
      coin: x.symbol, display: x.symbol, name: x.metadata?.name || x.symbol, category: category(x), status: x.marketStatus,
      mark: prev?.mark ?? null, mid: prev?.mid ?? null, funding: prev?.funding ?? null, dayVolume: prev?.dayVolume ?? 0, openInterest: prev?.openInterest ?? 0,
    });
    if (!prev) send({ type: 'subscribe', subscription: { channel: 'market', symbol: x.symbol } });
  }
}

function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }

function connect() {
  ws = new WebSocket(WS);
  ws.addEventListener('open', () => {
    send({ type: 'subscribe', subscription: { channel: 'allMids' } });
    for (const s of markets.keys()) send({ type: 'subscribe', subscription: { channel: 'market', symbol: s } });
  });
  ws.addEventListener('message', (e) => {
    let d; try { d = JSON.parse(e.data); } catch { return; }
    const ch = d.channel ?? d.type;
    if (ch === 'market') {
      const m = markets.get(d.symbol); if (!m) return;
      m.mark = Number(d.markPx); m.mid = Number(d.midPx || d.markPx);
      m.funding = Number(d.funding) / 100; // Phoenix streams funding as a percentage per hourly interval
      m.dayVolume = Number(d.dayNtlVlm); m.openInterest = Number(d.openInterest);
    } else if (ch === 'allMids') {
      for (const [s, v] of Object.entries(d.mids || {})) { const m = markets.get(s); if (m) m.mid = Number(v); }
    }
  });
  const again = () => { ws = null; setTimeout(connect, 2000); };
  ws.addEventListener('close', again);
  ws.addEventListener('error', () => { try { ws.close(); } catch {} });
}

export async function startPhoenix() {
  await loadMeta();
  connect();
  setInterval(() => loadMeta().catch((e) => console.error('[phoenix]', e.message)), 5 * 60e3).unref();
}

export const phoenix = {
  get: (s) => markets.get(s),
  list: () => [...markets.values()].filter((m) => m.status === 'active' && m.mark > 0),
};
