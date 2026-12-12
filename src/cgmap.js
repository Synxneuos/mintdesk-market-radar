// Market Radar: Phoenix market symbol -> Coingecko coin id (spot reference) and perp index id (cross-venue perps).
// Every id below was checked against Coingecko /coins/markets on 12 Dec 2026 (name and price matched the Phoenix market).
// Stocks, ETFs and pre-IPO names use Backed xStocks / PreStocks, which are SPL tokens on Solana.
// A mapping is also rejected at runtime if the Coingecko price is more than MAX_GAP away from the Phoenix mark.

export const CG_IDS = {
  // crypto
  BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', BNB: 'binancecoin', FIL: 'filecoin', FET: 'fetch-ai', ARB: 'arbitrum',
  CRV: 'curve-dao-token', AVAX: 'avalanche-2', XRP: 'ripple', ENA: 'ethena', kPEPE: 'pepe', RAY: 'raydium', ORCA: 'orca',
  ZEC: 'zcash', XLM: 'stellar', AAVE: 'aave', FARTCOIN: 'fartcoin', kBONK: 'bonk', NEAR: 'near', AERO: 'aerodrome-finance',
  DOGE: 'dogecoin', UNI: 'uniswap', JUP: 'jupiter-exchange-solana', PUMP: 'pump-fun', MORPHO: 'morpho', kSHIB: 'shiba-inu',
  RENDER: 'render-token', ONDO: 'ondo-finance', WLD: 'worldcoin-wld', VIRTUAL: 'virtual-protocol', TAO: 'bittensor',
  HYPE: 'hyperliquid', JTO: 'jito-governance-token', TRX: 'tron', VVV: 'venice-token', ZRO: 'layerzero', LTC: 'litecoin',
  ADA: 'cardano', NMR: 'numeraire', SUI: 'sui', LINK: 'chainlink', ORE: 'ore', METADAO: 'meta-2-2', DRV: 'derive',
  BP: 'backpack', MEGA: 'megaeth', SKR: 'seeker', XPL: 'plasma', CHIP: 'chip-2', MON: 'monad', PEARL: 'pearl-2',
  MET: 'meteora', LIT: 'lighter', PONS: 'pons', STONK: 'stonk-3',
  // commodities and FX
  GOLD: 'tether-gold', SILVER: 'kinesis-silver', EURUSD: 'euro-coin',
  // stocks and ETFs (xStocks on Solana)
  NVDA: 'nvidia-xstock', TSLA: 'tesla-xstock', AAPL: 'apple-xstock', MSFT: 'microsoft-xstock', AMZN: 'amazon-xstock',
  GOOGL: 'alphabet-xstock', META: 'meta-xstock', NFLX: 'netflix-xstock', AMD: 'amd-xstock', AVGO: 'broadcom-xstock',
  TSM: 'tsmc-xstock', MU: 'micron-technology-xstock', INTC: 'intel-xstock', ORCL: 'oracle-xstock', CRM: 'salesforce-xstock',
  CSCO: 'cisco-xstock', IBM: 'international-business-machines-xstock', PLTR: 'palantir-xstock', CRWD: 'crowdstrike-xstock',
  PANW: 'palo-alto-networks-xstock', MRVL: 'marvell-xstock', COIN: 'coinbase-xstock', HOOD: 'robinhood-xstock',
  MSTR: 'microstrategy-xstock', CRCL: 'circle-xstock', SNDK: 'sandisk-corporation-xstock', SKHY: 'sk-hynix-xstock',
  LLY: 'eli-lilly-xstock', MRNA: 'moderna-xstock', ASML: 'asml-xstock', OPEN: 'open-xstock',
  SPY: 'sp500-xstock', QQQ: 'nasdaq-xstock',
  // pre-IPO
  ANT: 'anthropic-xstock', SPCX: 'spacex-xstocks', OPENAI: 'openai-prestocks-2',
};

// Phoenix "k" markets are quoted per 1,000 tokens.
export const PRICE_MULT = { kPEPE: 1000, kBONK: 1000, kSHIB: 1000 };

// Coingecko /derivatives index_id for the same underlying, where it differs from the Phoenix symbol.
export const PERP_INDEX = { kPEPE: 'PEPE', kBONK: 'BONK', kSHIB: 'SHIB', GOLD: 'XAU', SILVER: 'XAG', WTIOIL: 'CL' };

export const MAX_GAP = 0.15;
