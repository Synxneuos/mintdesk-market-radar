# Market Radar · Mintdesk

**Pre-trade risk for every Phoenix perp on Solana, built on Coingecko data.**

Live: [mintdesk.world/radar](https://mintdesk.world/radar) (all markets) and inside the terminal at [mintdesk.world/app](https://mintdesk.world/app) (radar card + risk lines in the order ticket).
Demo video (1 min 38 s): [x.com/Synxneuos/status/2131675719415566375](https://x.com/Synxneuos/status/2131675719415566375)
Track: Long Tail · Trading & Financial Markets (Coingecko API × Superteam Solana Hackathon, December 2026).

![Market Radar: NVDA with pre-trade risk](docs/radar-nvda-risk.png)

## The problem

[Mintdesk](https://mintdesk.world) is a funded trading desk on Solana: traders buy a desk with USDC, trade simulated capital against Phoenix's live on-chain perps (crypto, US stocks, pre-IPO, ETFs, gold, silver, FX) and keep 80% of the profit. Every desk has a floor (for example a 3% daily loss limit). Almost every lost desk has the same cause: a position too big for how much that asset really moves in a day. A trader sees the leverage and the margin, but not that their floor is less than one normal day's move away.

## What Market Radar does

For every market, before the trader clicks buy:

- **Spot reference.** The Phoenix perp is matched to the same asset on Coingecko. Crypto maps to the coin. Stocks, ETFs and pre-IPO names map to their **xStocks / PreStocks SPL tokens on Solana**, and gold, silver and EUR map to tokenized versions. The radar shows how far the Phoenix mark sits from spot. A match is dropped automatically if the price is more than 15% away, so a wrong mapping can never feed the risk numbers.
- **Typical day.** 7-day realized volatility from hourly Coingecko prices.
- **Pre-trade risk.** For the order size the trader types, the radar shows:
  - the typical 1-day move in dollars
  - how far the desk floor is, in percent and in σ
  - the estimated chance the price touches the floor within 24h

  The number shown is the higher of two estimates: a driftless random walk (reflection principle) and a **back-test on real Coingecko history** (see below). The app says it is an estimate, not a forecast.
- **The same perp on other venues.** For each perp, the radar counts how many venues list it, takes the median basis, and puts Hyperliquid's hourly funding next to Phoenix's hourly funding. Both settle hourly, so the two numbers compare directly.
- **The Solana token itself.** For tokenized assets, the radar shows the SPL mint (from Coingecko) with a Solscan link.
- **All-markets board.** Filters for crypto, stocks, indices, commodities, pre-IPO and FX; sortable by spot gap, 24h move, volume and volatility.

Example, NVDA (typical day ±3.87%) on a $10,000 desk with $300 to the floor: a $20,000 order puts the floor 1.50% away, 0.4σ, and the radar shows about a **70%** chance of touching it within 24h. At $2,000 (screenshot above) the floor is 3.9σ away: a random walk says 0.0%, the back-test says 0.9%, and the radar shows the honest 1%.

| ![TSLA: spot, Solana DEX price and pool](docs/radar-tsla.png) | ![BTC: perps on 32 venues, Phoenix vs Hyperliquid funding](docs/radar-btc.png) |
|---|---|

## How Coingecko API is used

Coingecko data drives every number on the radar except the Phoenix mark and funding.

| Endpoint | Used for |
|---|---|
| `/coins/markets` (one call for all ~95 mapped ids) | spot price, 24h high/low, 1h/24h/7d change, volume, market cap |
| `/coins/{id}/market_chart?days=7` | hourly prices for 7-day realized volatility |
| `/derivatives` | same perp on other venues: basis, funding, open interest; Hyperliquid funding |
| `/coins/{id}` (platforms) | the asset's SPL mint on Solana |
| `/onchain/simple/networks/solana/token_price/{mints}` (up to 100 mints per call) | live Solana DEX price, 24h DEX volume, total liquidity |
| `/onchain/networks/solana/tokens/{mint}/pools` | the deepest Solana pool for the asset (DEX, address, liquidity) |

Calls are cached: spot for 1 min (paid plans) or 3 min (public), volatility for 30 min, derivatives for 5 min, mints for 24h, Solana DEX prices for 2 min, pools for 10 min. With a key, volatility is kept warm for every matched market (about 95 calls every 30 minutes). With a key, all SPL mints are looked up once a day in the background, so the board can show the DEX gap for every market. The onchain endpoints need a key (Demo or paid). They are spaced out to stay inside the rate limit. Failed calls back off instead of hammering the API. Data is attributed where it is shown ("Data provided by Coingecko").

## How Solana is used

- **Markets.** Every market is a Phoenix perp. Phoenix is an on-chain perps exchange on Solana; marks and hourly funding stream live from Phoenix.
- **Spot side, on-chain.** For stocks, ETFs and pre-IPO names, the spot reference is the xStocks / PreStocks SPL token on Solana. The radar reads that token's price, liquidity and deepest pool from Solana DEXes (Coingecko onchain data), links the mint on Solscan and the pool on GeckoTerminal, and shows the gap between the Solana perp and the Solana spot token.
- **In Mintdesk.** Traders sign in with a Solana wallet (Phantom, Solflare, MetaMask and other Wallet Standard wallets) and pay for desks in USDC on Solana. Payouts go out in USDC on Solana from a public reserve wallet. The radar sits in that same terminal.

## What was built during the hackathon (from 1 December 2026)

Mintdesk existed before (built from early December 2026). **Market Radar is a new, separate feature built during the hackathon**, and everything in this repo is part of it:

- `src/radar.js`: Coingecko client, caching, rate spacing, volatility and risk maths (the same file runs in production at mintdesk.world)
- `src/cgmap.js`: Phoenix symbol to Coingecko id map, checked by hand against `/coins/markets` on 12 Dec 2026, plus the runtime price-match guard
- `src/phoenix.js`: live Phoenix market feed for running the radar on its own
- `src/env.js`, `server.js`: zero-dependency server and API
- `public/index.html`: the radar board, market detail and pre-trade risk calculator
- `test/radar.test.js`, `test/radar.flow.test.js`: tests for the maths, the mapping guard and the full flow with Coingecko stubbed (including a check that the key only ever travels in the request header)
- In the Mintdesk terminal (private repo), new for the hackathon: the radar card, the ticket risk lines and the `/radar` page

## Run it

Node 22 or newer. There are no dependencies to install.

```bash
git clone https://github.com/Synxneuos/mintdesk-market-radar
cd mintdesk-market-radar
cp .env.example .env      # put your Coingecko key in .env (it is git-ignored)
npm test                  # 12 tests, no network
npm run calibrate         # optional: re-run the back-test, writes docs/calibration.md
npm start                 # http://localhost:8787
```

- `COINGECKO_API_KEY`: your key. `COINGECKO_PLAN=pro` covers the hackathon Analyst key and other paid plans (`pro-api.coingecko.com`); use `demo` for a Demo key.
- With no key, the radar still runs on the public API, but it refreshes more slowly and may hit rate limits.
- The key is sent only as a request header to Coingecko. It is never logged and never sent to the browser.

API: `GET /api/radar` (board) and `GET /api/radar/:symbol` (one market, for example `/api/radar/TSLA`).

## Are the numbers right? The back-test

`npm run calibrate` replays the risk estimate on 60 days of hourly Coingecko prices for 16 markets (crypto, xStocks, gold). Every 6 hours it takes the 7-day volatility exactly as the live radar does, places a floor k typical-day moves away on both sides, predicts the chance to touch it within 24h, and then checks the next 24 hours. Result (6,682 checks per row, full table in [docs/calibration.md](docs/calibration.md)):

| Floor distance | Random-walk model | What actually happened |
|---|---|---|
| 0.5σ | 61.7% | 45.2% |
| 1σ | 31.7% | 21.7% |
| 1.5σ | 13.4% | 11.0% |
| 2σ | 4.6% | 6.0% |
| 2.5σ | 1.2% | 3.5% |
| 3σ | 0.3% | 2.2% |
| 4σ | 0.0% | 0.8% |

Near floors the model is cautious. Far floors are the dangerous ones: there, real markets touch 2 to 7 times more often than a random walk says, because of fat tails. So the radar never shows the model alone. It shows the higher of the model and the back-test (`touchProbSafe` in `src/radar.js`, covered by tests). A trader who thinks a 3σ floor is safe sees about 2%, not 0.3%.

## Limits, honestly

- Volatility uses the last 7 days of hourly prices. A quiet week understates a news day.
- The floor-touch chance ignores fees, funding, drift and gaps such as weekends and earnings for stocks. It is there to make size risk visible, not to predict price.
- Thinly traded spot tokens are flagged. Their volatility is only a rough guide.
- Some xStock pools on Solana are nearly empty and print stale prices (on 12 Dec one sat 88% away from the perp with about $3K in it). A Solana DEX price more than 15% from the perp is marked "off" and never used.
- Venues report funding on their own intervals. Only Hyperliquid's hourly funding is compared directly with Phoenix's hourly funding.

## License

MIT
