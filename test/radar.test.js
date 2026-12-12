// Market Radar math: volatility, touch probability, median and the Coingecko price-match guard. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { realizedVol, touchProb, touchProbSafe, empiricalTouch, normCdf, median, gapOf, matchOk } from '../src/radar.js';
import { CG_IDS, PRICE_MULT } from '../src/cgmap.js';

test('normCdf matches known values', () => {
  assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-6);
  assert.ok(Math.abs(normCdf(1.96) - 0.975) < 1e-3);
  assert.ok(Math.abs(normCdf(-1) - 0.1587) < 1e-3);
});

test('realizedVol recovers the volatility of a known hourly series', () => {
  // alternating +1% / -1% log moves every hour: hourly vol = 1% (sample stdev, about 1.003%)
  const p = []; let x = 100;
  for (let i = 0; i <= 168; i++) { p.push([i * 3600e3, x]); x *= Math.exp(i % 2 ? -0.01 : 0.01); }
  const v = realizedVol(p);
  assert.ok(Math.abs(v.hourly - 0.01) < 0.0002, String(v.hourly));
  assert.ok(Math.abs(v.daily - 0.01 * Math.sqrt(24)) < 0.001);
  assert.equal(v.samples, 169);
});

test('realizedVol refuses short or broken series', () => {
  assert.equal(realizedVol([]), null);
  assert.equal(realizedVol([[0, 1], [1, 2]]), null);
  assert.equal(realizedVol(null), null);
});

test('touchProb: further away means less likely, zero distance means certain', () => {
  assert.equal(touchProb(0, 0.05), 1);
  const near = touchProb(0.02, 0.05); const far = touchProb(0.15, 0.05);
  assert.ok(near > far && near <= 1 && far >= 0);
  // one sigma away: 2 * (1 - 0.8413) = 0.317
  assert.ok(Math.abs(touchProb(0.05, 0.05) - 0.3173) < 0.002);
  assert.equal(touchProb(0.05, 0), null);
});

test('median', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([NaN, null]), null);
});

test('price-match guard rejects a different asset', () => {
  assert.ok(matchOk(gapOf(100.5, 100)));
  assert.ok(!matchOk(gapOf(130, 100)));
  assert.ok(matchOk(gapOf(0.0036, 0.0000036, 1000)), 'k markets are per 1,000 tokens');
  assert.equal(gapOf(0, 1), null);
  assert.ok(!matchOk(null));
});

test('every k market has a price multiplier and an id', () => {
  for (const k of Object.keys(PRICE_MULT)) assert.ok(CG_IDS[k], k);
  for (const [s, id] of Object.entries(CG_IDS)) assert.match(id, /^[a-z0-9-]+$/, s);
});

test('touchProbSafe never shows less than the model or the back-test', () => {
  for (const k of [0.3, 0.5, 1, 1.7, 2, 2.5, 3, 3.5, 5]) {
    const safe = touchProbSafe(k * 0.05, 0.05); const model = touchProb(k * 0.05, 0.05); const emp = empiricalTouch(k);
    assert.ok(safe >= model - 1e-12, `k=${k}`);
    if (emp !== null) assert.ok(safe >= emp - 1e-12, `k=${k}`);
  }
  assert.ok(Math.abs(empiricalTouch(2) - 0.06) < 1e-9);
  assert.ok(touchProbSafe(0.15, 0.05) > touchProb(0.15, 0.05), 'at 3 sigma the back-test is higher than the model');
  assert.ok(empiricalTouch(6) < empiricalTouch(4));
});
