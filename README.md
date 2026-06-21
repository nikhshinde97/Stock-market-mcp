# Indian Market MCP Server

A production-ready **Model Context Protocol (MCP) server** for Indian equity market research and daily analysis. Designed to be used with Claude Desktop or any MCP-compatible client.

> ⚠️ **This is NOT financial advice. This is research support based on publicly available data. Please consult a SEBI-registered investment adviser before making investment decisions.**

---

## Features

| Capability | Tool |
|---|---|
| Daily market report (Nifty/Sensex/Sector/Macro) | `get_daily_market_report` |
| Single stock deep-dive analysis | `analyze_stock` |
| Multi-stock comparison | `compare_stocks` |
| Today's watchlist candidates | `find_today_watchlist` |
| High-risk stocks to be careful with | `find_stocks_to_avoid` |
| Sector sentiment table | `get_sector_sentiment` |
| Detailed risk report | `get_risk_report` |
| News impact analysis | `get_news_impact` |

### Market coverage
- NSE / BSE
- Nifty 50, Nifty 100, Nifty 500
- Bank Nifty, Nifty IT, Sectoral indices
- All Nifty 50 constituent stocks (with sector mapping)

---

## Quick Start

### Prerequisites
- Node.js ≥ 18
- npm ≥ 9

### Install

```bash
cd indian-market-mcp
npm install
npm run build
```

### Configure

```bash
cp .env.example .env
# Edit .env — at minimum set NEWS_API_KEY
```

### Run (stdio mode for Claude Desktop)

```bash
npm start
```

### Run (development mode)

```bash
npm run dev
```

---

## Claude Desktop Configuration

Add this to your `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "indian-market-mcp": {
      "command": "node",
      "args": ["/absolute/path/to/indian-market-mcp/dist/index.js"],
      "env": {
        "NEWS_API_KEY": "your_newsapi_org_key",
        "MARKET_DATA_PROVIDER": "yahoo",
        "CACHE_TTL_PRICE_MINUTES": "5",
        "LOG_LEVEL": "info"
      }
    }
  }
}
```

**Config file locations:**
- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`
- **Linux:** `~/.config/claude/claude_desktop_config.json`

---

## API / Data Source Setup

### Yahoo Finance (free, no API key required)
Works out of the box via the `yahoo-finance2` npm package. Provides:
- Real-time and delayed quotes for `.NS` (NSE) and `.BO` (BSE) symbols
- Historical OHLCV data (used for technical indicators)
- Basic fundamentals (PE, PB, ROE, debt ratios, insider holdings)

**Limitations of free Yahoo Finance data:**
- Promoter pledge data is NOT available (requires paid Indian data vendor)
- DII holding breakdown is NOT available
- Real-time data may be 15–20 minutes delayed
- Occasional rate limits / 429 errors (handled with retry + delay)
- Data quality for smaller caps may be poor

### NewsAPI (free tier: 500 req/day)
1. Register at [https://newsapi.org](https://newsapi.org)
2. Copy your API key to `NEWS_API_KEY` in `.env`

**Limitations:**
- Free tier is delayed by up to 24 hours for some sources
- Only English-language news
- No real-time NSE/BSE corporate announcement feed (use NSE website for that)

### NSE Corporate Actions (unofficial API)
- Used for corporate announcements, results dates, dividends
- No API key required but subject to NSE's rate limiting and ToS
- Requests are delayed by `NSE_REQUEST_DELAY_MS` (default: 1500ms)
- May break if NSE changes their internal API structure

### Data You Cannot Get for Free
| Data Point | Requires |
|---|---|
| Real-time tick data | NSE data vendor subscription |
| Promoter pledge % | Paid data vendor (e.g., Trendlyne, Screener Pro) |
| Exact DII breakdown | BSE/NSE bulk deal data (parseable but complex) |
| FII/DII daily flow | NSE website (scraping, fragile) |
| Exact delivery volume | NSE bhavcopy files |
| RBI policy feed | RBI website RSS |
| Accurate P&L trends | Quarterly result scraping or paid vendor |

---

## Environment Variables

See `.env.example` for the full list. Key variables:

| Variable | Default | Description |
|---|---|---|
| `TRANSPORT` | `stdio` | `stdio` for Claude Desktop, `http` for API |
| `MARKET_DATA_PROVIDER` | `yahoo` | `yahoo` or `mock` |
| `NEWS_API_KEY` | — | NewsAPI.org key |
| `CACHE_TTL_PRICE_MINUTES` | `5` | Price cache TTL |
| `CACHE_TTL_FUNDAMENTALS_HOURS` | `12` | Fundamentals cache TTL |
| `LOG_LEVEL` | `info` | `error`/`warn`/`info`/`debug` |
| `SEBI_REGISTERED_ADVISER` | `false` | Set `true` only if SEBI-licensed |

---

## MCP Tools Reference

### `get_daily_market_report`
```json
{
  "date": "2026-05-04",
  "universe": "NIFTY50",
  "riskProfile": "balanced",
  "timeHorizon": "swing",
  "maxStocks": 10
}
```

### `analyze_stock`
```json
{
  "symbol": "RELIANCE.NS",
  "timeHorizon": "positional",
  "riskProfile": "balanced"
}
```

### `compare_stocks`
```json
{
  "symbols": ["TCS.NS", "INFY.NS", "HCLTECH.NS"],
  "timeHorizon": "long_term"
}
```

### `find_today_watchlist`
```json
{
  "universe": "NIFTY50",
  "maxStocks": 5,
  "riskProfile": "conservative"
}
```

### `find_stocks_to_avoid`
```json
{
  "universe": "NIFTY100",
  "maxStocks": 8
}
```

### `get_sector_sentiment`
```json
{
  "date": "2026-05-04"
}
```

### `get_risk_report`
```json
{
  "symbol": "ADANIENT.NS"
}
```

### `get_news_impact`
```json
{
  "symbol": "SUNPHARMA.NS",
  "dateRange": "7d"
}
```

---

## Scoring Model

Scores are on a 0–100 scale. Higher = better research candidate (NOT a buy/sell recommendation).

### Default weights (swing trading)
| Component | Weight |
|---|---|
| Technical Analysis | 25% |
| Fundamental Analysis | 25% |
| News Sentiment | 20% |
| Sector Strength | 10% |
| Valuation Comfort | 10% |
| Risk Penalty | -10% |

### Intraday weights
Technical: 40% | News: 30% | Sector: 15% | Fundamentals: 5%

### Long-term weights
Fundamentals: 35% | Valuation: 25% | Technical: 15% | Sector: 10% | News: 10% | Risk: -5%

### Recommendation Labels
| Label | Meaning |
|---|---|
| `WATCH` | Worth adding to a research watchlist |
| `RESEARCH_FURTHER` | Mixed signals — needs more analysis |
| `AVOID` | High-risk or weak setup |
| `DATA_INSUFFICIENT` | Not enough data to score reliably |

---

## Security Notes

1. **No hardcoded credentials** — all keys via `.env`
2. **URL allowlist** — only pre-approved data provider URLs are contacted
3. **Prompt-injection defence** — all news articles, corporate announcements, and web content are sanitised before processing. Patterns like "ignore previous instructions" or "guaranteed profit" are redacted and logged.
4. **Rate limiting** — Yahoo Finance calls are spaced with `RATE_LIMIT_YAHOO_DELAY_MS` delay
5. **Retry logic** — axios-retry handles transient failures
6. **Timeout** — all HTTP calls have a 10-second timeout
7. **Input validation** — all MCP tool inputs are validated with Zod schemas
8. **Log files only** — in `stdio` mode, the logger never writes to `stdout` (which would corrupt the MCP wire protocol)

---

## Red Flag Detection

The server automatically checks for:

- Promoter pledge > 30% (HIGH), > 50% (CRITICAL)
- Debt-to-equity > 2 (HIGH), > 3 (VERY HIGH)
- Profit declining YoY
- Revenue declining YoY
- Very low liquidity (< 50K avg volume)
- Governance/regulatory concern in corporate filings
- Multiple negative news items
- Unusual volume with negative news
- RSI extreme readings (> 75 or < 25)
- Very high valuation premium vs sector PE

---

## Testing

```bash
# Run all tests
npm test

# With coverage
npm run test:coverage

# TypeScript type check (no emit)
npm run lint
```

Tests cover:
- Scoring weight logic (`tests/scoring.test.ts`)
- Input validators and injection detection (`tests/validators.test.ts`)
- Risk scoring with edge cases (`tests/riskScoring.test.ts`)
- Technical analysis scoring (`tests/technicalAnalysis.test.ts`)
- Mock data helpers (`tests/marketData.mock.ts`)

---

## Example Daily Report Output

```
# Indian Market Research Report
Date: 2026-05-04
Data Timestamp: 2026-05-04 09:45:32 IST (2 minute(s) ago)
Market Status: OPEN
Universe: NIFTY50 | Risk Profile: balanced | Time Horizon: swing

---

## Market Overview
| Index   | Value       | Change  |
|---------|-------------|---------|
| Nifty 50 | ₹22,450.50 | +0.82%  |
| Sensex  | ₹73,812.40  | +0.75%  |
| Bank Nifty | ₹48,320.00 | +1.12% |

Overall Trend: BULLISH

## Global Cues
| | Value |
|---|---|
| USD/INR | 83.42 |
| Brent Crude | $78.50 |
| Gold | $2,315.00 |
| US Markets | BULLISH |
| Asian Markets | SIDEWAYS |

## Sector Strength
### Strong Sectors
- **BANKING** (+1.20%) — Top: HDFCBANK, ICICIBANK, AXISBANK

### Weak Sectors
- **METALS** (-0.80%) — Weak: JSWSTEEL, TATASTEEL, HINDALCO

---

## Watchlist Candidates
### 1. HDFC Bank (HDFCBANK.NS)
- **Price:** ₹1,645.20 | **Change:** +1.35%
- **Label:** Strong watchlist candidate
- **Confidence:** 74/100 | **Risk:** LOW
- **Why worth researching:** strong technical momentum, sound fundamentals

...

---

> ⚠️ This is not financial advice. This is research support based on available public data.
> Please consult a SEBI-registered investment adviser before making investment decisions.
```

---

## Project Structure

```
indian-market-mcp/
├── src/
│   ├── index.ts                  # Entry point; connects transport
│   ├── server.ts                 # MCP Server with tool registry
│   ├── config.ts                 # Env-based config with Zod validation
│   ├── data/
│   │   └── universes.ts          # Nifty 50 stock list with sector mapping
│   ├── tools/
│   │   ├── analyzeStock.ts
│   │   ├── dailyMarketReport.ts
│   │   ├── compareStocks.ts
│   │   ├── findWatchlist.ts
│   │   ├── findAvoidList.ts
│   │   ├── sectorSentiment.ts
│   │   ├── riskReport.ts
│   │   └── newsImpact.ts
│   ├── services/
│   │   ├── cacheService.ts       # NodeCache with per-store TTLs
│   │   ├── marketDataService.ts  # Yahoo Finance adapter
│   │   ├── fundamentalsService.ts
│   │   ├── technicalAnalysisService.ts
│   │   ├── newsService.ts        # NewsAPI + sanitisation
│   │   ├── sentimentService.ts   # Rule-based sentiment classifier
│   │   ├── corporateActionsService.ts
│   │   └── riskScoringService.ts
│   ├── types/
│   │   ├── stock.ts
│   │   ├── report.ts
│   │   └── scoring.ts
│   └── utils/
│       ├── logger.ts             # Winston logger (file-only in stdio mode)
│       ├── validators.ts         # Zod schemas + injection detection
│       ├── date.ts               # IST timezone, market hours
│       └── formatters.ts        # Markdown report builders
├── tests/
│   ├── scoring.test.ts
│   ├── validators.test.ts
│   ├── riskScoring.test.ts
│   ├── technicalAnalysis.test.ts
│   └── marketData.mock.ts
├── .env.example
├── package.json
├── tsconfig.json
└── README.md
```

---

## Known Limitations

1. **Yahoo Finance rate limits** — fetching a full Nifty 50 analysis makes ~50+ API calls. The built-in delay may make the daily report take 30–90 seconds to generate. Consider reducing `maxStocks` or increasing the cache TTL.

2. **Promoter pledge** — not available from Yahoo Finance. Reports will show "N/A" for this field unless you integrate a paid data source.

3. **FII/DII daily flow** — not available via free APIs. The report marks this as unavailable.

4. **News quality** — NewsAPI free tier may miss Indian-specific news. For better coverage consider a paid plan or integrate an Indian business news RSS feed.

5. **NSE unofficial API** — the corporate actions service calls NSE's internal API which can break without notice. If it fails, the server falls back gracefully.

6. **No real-time tick data** — intraday analysis is based on the most recent delayed quote, not tick data.

---

## Compliance Note

This server does not constitute a SEBI-regulated investment advisory service. Every report output includes the mandatory disclaimer. Set `SEBI_REGISTERED_ADVISER=true` in `.env` only if your organisation holds a valid SEBI RIA / RA licence and you have configured the server accordingly.

---

## License

MIT
