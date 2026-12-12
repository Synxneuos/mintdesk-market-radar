# Calibration of the floor-touch estimate

Generated 2026-12-12 08:08 UTC by `npm run calibrate` from Coingecko `/coins/{id}/market_chart` (last 60 days, hourly prices).

Method: every 6 hours, 7-day realized volatility from the previous 168 hourly prices (the live radar's maths), a floor placed k typical-day moves away on both sides, the predicted chance to touch it within 24h (the live radar's formula), then the next 24 hourly prices checked. 16 markets: BTC, ETH, SOL, HYPE, XRP, DOGE, JUP, kBONK, PUMP, TSLA, NVDA, AAPL, COIN, MSTR, SPY, GOLD.

| Floor distance | Predicted touch rate | Actual touch rate | Checks |
|---|---|---|---|
| 0.5σ | 61.7% | 45.2% | 6682 |
| 1σ | 31.7% | 21.7% | 6682 |
| 1.5σ | 13.4% | 11.0% | 6682 |
| 2σ | 4.6% | 6.0% | 6682 |
| 2.5σ | 1.2% | 3.5% | 6682 |
| 3σ | 0.3% | 2.2% | 6682 |
| 4σ | 0.0% | 0.8% | 6682 |

At 1σ, by market:

| Market | Predicted | Actual | Checks |
|---|---|---|---|
| BTC | 31.7% | 23.0% | 418 |
| ETH | 31.7% | 20.8% | 418 |
| SOL | 31.7% | 20.6% | 418 |
| HYPE | 31.7% | 22.6% | 416 |
| XRP | 31.7% | 21.9% | 416 |
| DOGE | 31.7% | 19.5% | 416 |
| JUP | 31.7% | 24.2% | 418 |
| kBONK | 31.7% | 22.2% | 418 |
| PUMP | 31.7% | 19.9% | 418 |
| TSLA | 31.7% | 16.5% | 418 |
| NVDA | 31.7% | 23.9% | 418 |
| AAPL | 31.7% | 17.5% | 418 |
| COIN | 31.7% | 24.6% | 418 |
| MSTR | 31.7% | 22.5% | 418 |
| SPY | 31.7% | 21.3% | 418 |
| GOLD | 31.7% | 26.1% | 418 |

Notes: hourly closes miss touches that happen inside an hour, so the actual rate here is a floor on the true rate. Stock tokens trade 24/7 on Solana but their reference market does not, which flattens weekends. Where actual runs above predicted, the radar is too optimistic and a trader should read its number as a minimum.

What the radar does with this: it shows the higher of the model and this back-test (`touchProbSafe` in `src/radar.js`), so the far floors, where real markets touch more often than a random walk says, are not understated. The table it uses:

```js
export const CALIBRATION = [[0.5,0.4524],[1,0.2169],[1.5,0.1097],[2,0.06],[2.5,0.0352],[3,0.0221],[4,0.0081]];
```
