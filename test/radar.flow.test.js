// Market Radar end to end with Coingecko stubbed: spot match, volatility, SPL mint, Solana DEX price and pool. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.COINGECKO_API_KEY = 'stub-key-not-real';
const MINT = 'XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB';
const seen = [];
globalThis.fetch = async (url, opts) => {
  const u = String(url); seen.push({ u, h: opts?.headers || {} });
  const ok = (j) => ({ ok: true, status: 200, json: async () => j });
  if (u.includes('/coins/markets')) return ok([{ id: 'tesla-xstock', symbol: 'tslax', name: 'Tesla xStock', current_price: 350, high_24h: 355, low_24h: 340, total_volume: 5e6 }, { id: 'bitcoin', symbol: 'btc', name: 'Bitcoin', current_price: 100, total_volume: 1e9 }]);
  if (u.includes('/derivatives')) return ok([{ index_id: 'TSLA', contract_type: 'perpetual', coin_id: null, market: 'Binance (Futures)', basis: 0.1, funding_rate: 0.002, open_interest: 1e6 }, { index_id: 'TSLA', contract_type: 'perpetual', coin_id: null, market: 'Hyperliquid (Futures)', basis: 0.05, funding_rate: 0.001, open_interest: 2e6 }]);
  if (u.includes('/market_chart')) return ok({ prices: Array.from({ length: 169 }, (_, i) => [i * 3600e3, 350 * Math.exp((i % 2 ? -1 : 1) * 0.005)]) });
  if (u.includes('/onchain/simple')) return ok({ data: { attributes: { token_prices: { [MINT]: '349.1' }, h24_volume_usd: { [MINT]: '1200000' }, total_reserve_in_usd: { [MINT]: '2500000' } } } });
  if (u.includes('/pools')) return ok({ data: [{ attributes: { name: 'small', address: 'P1', reserve_in_usd: '100', volume_usd: { h24: '1' } }, relationships: { dex: { data: { id: 'orca' } } } }, { attributes: { name: 'TSLAx / USDC', address: 'P2', reserve_in_usd: '2400000', volume_usd: { h24: '900000' } }, relationships: { dex: { data: { id: 'raydium-clmm' } } } }] });
  if (u.includes('/coins/tesla-xstock')) return ok({ platforms: { solana: MINT } });
  return ok({});
};
const { radar, board, setMarketSource } = await import('../src/radar.js');
const mk = { TSLA: { coin: 'TSLA', display: 'TSLA', name: 'Tesla', category: 'equity', mark: 351, funding: 1e-5 }, BTC: { coin: 'BTC', display: 'BTC', name: 'Bitcoin', category: 'crypto', mark: 140, funding: 1e-5 } };
setMarketSource({ get: (s) => mk[s], list: () => Object.values(mk) });

test('radar for a tokenized stock: spot, volatility, SPL mint, Solana DEX, other venues', async () => {
  const d = await radar('TSLA');
  assert.equal(d.spot.matched, true);
  assert.ok(Math.abs(d.spot.gapPct - (351 / 350 - 1) * 100) < 1e-9);
  assert.ok(Math.abs(d.vol.hourly - 0.01) < 0.0005);
  assert.equal(d.solanaDex.mint, MINT);
  assert.ok(Math.abs(d.solanaDex.gapPct - (351 / 349.1 - 1) * 100) < 1e-9);
  assert.equal(d.solanaDex.pool.address, 'P2', 'deepest pool wins');
  assert.equal(d.perps.venues, 2);
  assert.equal(d.perps.hyperliquidFundingPctHour, 0.001);
  assert.ok(Math.abs(d.phoenix.fundingPctHour - 0.001) < 1e-12);
});

test('a price far from the Phoenix mark is not used', async () => {
  const d = await radar('BTC'); // Coingecko 100 vs Phoenix 140: 40% apart
  assert.equal(d.spot.matched, false);
  assert.equal(d.vol, null);
});

test('board carries the Solana DEX gap and the key goes only in the header', async () => {
  const b = await board();
  const t = b.find((x) => x.coin === 'TSLA');
  assert.ok(t.dexGapPct > 0 && t.dexReserveUsd === 2500000);
  for (const s of seen) { assert.ok(!s.u.includes('stub-key-not-real'), 'key never in a URL'); assert.equal(s.h['x-cg-pro-api-key'], 'stub-key-not-real'); }
});

test('a Solana DEX price far from the perp is flagged, not used', async () => {
  const { dexView } = await import('../src/radar.js');
  const dex = new Map([['M1', { price: 705.9, reserveUsd: 3114, volume24h: 136 }], ['M2', { price: 0.0036, reserveUsd: 5e5, volume24h: 1e4 }]]);
  const off = dexView('M1', dex, 86.02, 1); // seen live: a near-empty xStock pool 88% away from the perp
  assert.equal(off.matched, false); assert.equal(off.thin, true);
  const ok = dexView('M2', dex, 3.61, 1000); // k market, per 1,000 tokens
  assert.equal(ok.matched, true); assert.ok(Math.abs(ok.price - 3.6) < 1e-9);
  assert.equal(dexView('nope', dex, 1, 1), null);
});
