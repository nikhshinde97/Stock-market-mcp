import YahooFinance from "yahoo-finance2";
import { appConfig } from "../config.js";
import { cacheService } from "./cacheService.js";
import { logger, logApiCall, logError } from "../utils/logger.js";
import type { StockQuote, OHLCV, IndexQuote, MacroData } from "../types/stock.js";
import type { TrendDirection } from "../types/stock.js";

const yahooFinance = new YahooFinance({
  logger: {
    info: (...a: unknown[]) => logger.debug(String(a[0])),
    warn: (...a: unknown[]) => logger.warn(String(a[0])),
    error: (...a: unknown[]) => logger.error(String(a[0])),
    debug: (...a: unknown[]) => logger.debug(String(a[0])),
    dir: (...a: unknown[]) => logger.debug(String(a[0])),
  },
});

// Minimal delay between Yahoo Finance calls to respect rate limits
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const INDICES: Record<string, { symbol: string; name: string }> = {
  nifty50: { symbol: "^NSEI", name: "Nifty 50" },
  sensex: { symbol: "^BSESN", name: "BSE Sensex" },
  bankNifty: { symbol: "^NSEBANK", name: "Bank Nifty" },
  niftyIT: { symbol: "^CNXIT", name: "Nifty IT" },
  niftyMidcap: { symbol: "^NSEMDCP50", name: "Nifty Midcap 50" },
  usdInr: { symbol: "INR=X", name: "USD/INR" },
  crude: { symbol: "BZ=F", name: "Brent Crude" },
  gold: { symbol: "GC=F", name: "Gold Futures" },
  sp500: { symbol: "^GSPC", name: "S&P 500" },
  nikkei: { symbol: "^N225", name: "Nikkei 225" },
};

export class MarketDataService {
  async getStockQuote(symbol: string): Promise<StockQuote | null> {
    const cacheKey = `quote:${symbol}`;
    const cached = cacheService.getPrice<StockQuote>(cacheKey);
    if (cached) return cached;

    try {
      await delay(appConfig.rateLimitYahooDelayMs);
      const start = Date.now();
      const q = await yahooFinance.quote(symbol);
      logApiCall("yahoo", `quote/${symbol}`, Date.now() - start);

      if (!q || q.regularMarketPrice == null) {
        logger.warn("yahoo_empty_quote", { symbol });
        return null;
      }

      const result: StockQuote = {
        symbol,
        exchange: symbol.endsWith(".BO") ? "BSE" : "NSE",
        companyName: q.longName ?? q.shortName ?? symbol,
        currentPrice: q.regularMarketPrice,
        previousClose: q.regularMarketPreviousClose ?? q.regularMarketPrice,
        change: q.regularMarketChange ?? 0,
        changePercent: q.regularMarketChangePercent ?? 0,
        dayHigh: q.regularMarketDayHigh ?? q.regularMarketPrice,
        dayLow: q.regularMarketDayLow ?? q.regularMarketPrice,
        volume: q.regularMarketVolume ?? 0,
        avgVolume: q.averageDailyVolume3Month ?? q.averageDailyVolume10Day ?? 0,
        fiftyTwoWeekHigh: q.fiftyTwoWeekHigh ?? q.regularMarketPrice,
        fiftyTwoWeekLow: q.fiftyTwoWeekLow ?? q.regularMarketPrice,
        marketCap: q.marketCap,
        timestamp: new Date(),
        dataSource: "Yahoo Finance",
      };

      cacheService.setPrice(cacheKey, result);
      return result;
    } catch (err) {
      logError(`getStockQuote(${symbol})`, err);
      return null;
    }
  }

  async getHistoricalOHLCV(
    symbol: string,
    days = 250
  ): Promise<OHLCV[]> {
    const cacheKey = `hist:${symbol}:${days}`;
    const cached = cacheService.getPrice<OHLCV[]>(cacheKey);
    if (cached) return cached;

    try {
      await delay(appConfig.rateLimitYahooDelayMs);
      const period1 = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const period2 = new Date();
      const start = Date.now();
      const rows = await yahooFinance.historical(symbol, {
        period1: period1.toISOString(),
        period2: period2.toISOString(),
        interval: "1d",
      });
      logApiCall("yahoo", `historical/${symbol}`, Date.now() - start);

      const result: OHLCV[] = rows
        .filter((r) => r.close != null)
        .map((r) => ({
          date: r.date,
          open: r.open ?? r.close,
          high: r.high ?? r.close,
          low: r.low ?? r.close,
          close: r.close,
          volume: r.volume ?? 0,
          adjClose: r.adjClose,
        }));

      cacheService.setPrice(cacheKey, result);
      return result;
    } catch (err) {
      logError(`getHistoricalOHLCV(${symbol})`, err);
      return [];
    }
  }

  async getIndexQuote(indexKey: keyof typeof INDICES): Promise<IndexQuote | null> {
    const idx = INDICES[indexKey];
    if (!idx) return null;
    const cacheKey = `index:${idx.symbol}`;
    const cached = cacheService.getPrice<IndexQuote>(cacheKey);
    if (cached) return cached;

    try {
      await delay(appConfig.rateLimitYahooDelayMs);
      const q = await yahooFinance.quote(idx.symbol);
      if (!q || q.regularMarketPrice == null) return null;

      const result: IndexQuote = {
        symbol: idx.symbol,
        name: idx.name,
        value: q.regularMarketPrice,
        change: q.regularMarketChange ?? 0,
        changePercent: q.regularMarketChangePercent ?? 0,
        timestamp: new Date(),
      };
      cacheService.setPrice(cacheKey, result);
      return result;
    } catch (err) {
      logError(`getIndexQuote(${indexKey})`, err);
      return null;
    }
  }

  async getMacroData(): Promise<MacroData> {
    const cacheKey = "macro:global";
    const cached = cacheService.getPrice<MacroData>(cacheKey);
    if (cached) return cached;

    const [usdInrQ, crudeQ, goldQ, sp500Q, nikkeiQ] = await Promise.allSettled([
      this.getIndexQuote("usdInr"),
      this.getIndexQuote("crude"),
      this.getIndexQuote("gold"),
      this.getIndexQuote("sp500"),
      this.getIndexQuote("nikkei"),
    ]);

    const usdInr = usdInrQ.status === "fulfilled" ? usdInrQ.value?.value ?? null : null;
    const crude = crudeQ.status === "fulfilled" ? crudeQ.value?.value ?? null : null;
    const gold = goldQ.status === "fulfilled" ? goldQ.value?.value ?? null : null;

    const sp500 = sp500Q.status === "fulfilled" ? sp500Q.value : null;
    const nikkei = nikkeiQ.status === "fulfilled" ? nikkeiQ.value : null;

    function trend(q: IndexQuote | null): TrendDirection | null {
      if (!q) return null;
      if (q.changePercent > 0.5) return "BULLISH";
      if (q.changePercent < -0.5) return "BEARISH";
      return "SIDEWAYS";
    }

    const result: MacroData = {
      usdInr,
      crudeBrent: crude,
      gold,
      usMarketTrend: trend(sp500),
      asianMarketTrend: trend(nikkei),
      rbiPolicyNews: null,
      timestamp: new Date(),
    };

    cacheService.setPrice(cacheKey, result);
    return result;
  }

  async getMultipleQuotes(symbols: string[]): Promise<Map<string, StockQuote>> {
    const results = new Map<string, StockQuote>();
    for (const sym of symbols) {
      const q = await this.getStockQuote(sym);
      if (q) results.set(sym, q);
    }
    return results;
  }
}

export const marketDataService = new MarketDataService();
