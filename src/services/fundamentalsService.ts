import YahooFinance from "yahoo-finance2";
import { cacheService } from "./cacheService.js";
import { appConfig } from "../config.js";
import { logger, logApiCall, logError } from "../utils/logger.js";
import type { FundamentalData } from "../types/stock.js";

const yahooFinance = new YahooFinance({
  logger: {
    info: (...a: unknown[]) => logger.debug(String(a[0])),
    warn: (...a: unknown[]) => logger.warn(String(a[0])),
    error: (...a: unknown[]) => logger.error(String(a[0])),
    debug: (...a: unknown[]) => logger.debug(String(a[0])),
    dir: (...a: unknown[]) => logger.debug(String(a[0])),
  },
});

// Sector average PE ratios (approximate 2024-2025 India)
const SECTOR_PE: Record<string, number> = {
  IT: 25,
  BANKING: 15,
  FMCG: 45,
  AUTO: 20,
  PHARMA: 30,
  ENERGY: 12,
  METALS: 10,
  CEMENT: 25,
  FINANCE: 20,
  TELECOM: 35,
  INFRASTRUCTURE: 22,
  CHEMICALS: 28,
  REALTY: 18,
  CONSUMER: 40,
  CONGLOMERATE: 20,
  OTHER: 20,
};

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function normalizeDebtToEquity(value: number | null | undefined): number | null {
  if (value == null) return null;
  // Yahoo often returns D/E as a percentage-style number for Indian equities.
  return value > 10 ? value / 100 : value;
}

export class FundamentalsService {
  async getFundamentals(symbol: string, sector = "OTHER"): Promise<FundamentalData | null> {
    const cacheKey = `fundamentals:${symbol}`;
    const cached = cacheService.getFundamentals<FundamentalData>(cacheKey);
    if (cached) return cached;

    try {
      await delay(appConfig.rateLimitYahooDelayMs);
      const start = Date.now();
      const summary = await yahooFinance.quoteSummary(symbol, {
        modules: [
          "financialData",
          "defaultKeyStatistics",
          "summaryDetail",
          "majorHoldersBreakdown",
          "earningsTrend",
        ],
      });
      logApiCall("yahoo", `quoteSummary/${symbol}`, Date.now() - start);

      const fd = summary.financialData;
      const ks = summary.defaultKeyStatistics;
      const sd = summary.summaryDetail;
      const mh = summary.majorHoldersBreakdown;

      const revenueGrowth = fd?.revenueGrowth != null ? fd.revenueGrowth * 100 : null;
      const earningsGrowth = fd?.earningsGrowth != null ? fd.earningsGrowth * 100 : null;

      const result: FundamentalData = {
        peRatio: sd?.trailingPE ?? null,
        pbRatio: ks?.priceToBook ?? null,
        roe: fd?.returnOnEquity != null ? fd.returnOnEquity * 100 : null,
        roce: null, // not directly in Yahoo Finance free data
        debtToEquity: normalizeDebtToEquity(fd?.debtToEquity),
        revenueGrowthYoy: revenueGrowth,
        profitGrowthYoy: earningsGrowth,
        eps: ks?.trailingEps ?? null,
        freeCashFlow: fd?.freeCashflow ?? null,
        promoterHolding: mh?.insidersPercentHeld != null ? mh.insidersPercentHeld * 100 : null,
        promoterPledge: null, // not in Yahoo Finance; requires NSE data
        fiiHolding: mh?.institutionsPercentHeld != null ? mh.institutionsPercentHeld * 100 : null,
        diiHolding: null, // requires NSE data
        dividendYield: sd?.dividendYield != null ? sd.dividendYield * 100 : null,
        bookValue: ks?.bookValue ?? null,
        enterpriseValue: ks?.enterpriseValue ?? null,
        sectorPe: SECTOR_PE[sector] ?? SECTOR_PE["OTHER"] ?? 20,
        dataSource: "Yahoo Finance",
        lastUpdated: new Date(),
      };

      cacheService.setFundamentals(cacheKey, result);
      return result;
    } catch (err) {
      logError(`getFundamentals(${symbol})`, err);
      return null;
    }
  }

  scoreFundamentals(f: FundamentalData, sector = "OTHER"): number {
    let score = 50;
    const sectorPe = SECTOR_PE[sector] ?? 20;

    // PE ratio vs sector (±15)
    if (f.peRatio != null) {
      const peDiff = (sectorPe - f.peRatio) / sectorPe;
      if (peDiff > 0.2) score += 15; // trading at >20% discount to sector PE
      else if (peDiff > 0) score += 7;
      else if (peDiff < -0.3) score -= 15; // more than 30% premium
      else if (peDiff < -0.15) score -= 7;
    }

    // ROE (±15)
    if (f.roe != null) {
      if (f.roe > 20) score += 15;
      else if (f.roe > 15) score += 10;
      else if (f.roe > 10) score += 5;
      else if (f.roe < 5) score -= 15;
      else if (f.roe < 8) score -= 7;
    }

    // Debt to equity (±15)
    if (f.debtToEquity != null) {
      if (f.debtToEquity < 0.3) score += 15;
      else if (f.debtToEquity < 0.8) score += 7;
      else if (f.debtToEquity > 2.0) score -= 15;
      else if (f.debtToEquity > 1.0) score -= 7;
    }

    // Revenue growth (±10)
    if (f.revenueGrowthYoy != null) {
      if (f.revenueGrowthYoy > 20) score += 10;
      else if (f.revenueGrowthYoy > 10) score += 5;
      else if (f.revenueGrowthYoy < 0) score -= 10;
      else if (f.revenueGrowthYoy < 5) score -= 3;
    }

    // Profit growth (±10)
    if (f.profitGrowthYoy != null) {
      if (f.profitGrowthYoy > 20) score += 10;
      else if (f.profitGrowthYoy > 10) score += 5;
      else if (f.profitGrowthYoy < 0) score -= 10;
    }

    // Dividend yield (±3)
    if (f.dividendYield != null && f.dividendYield > 2) score += 3;

    // Promoter holding (±5)
    if (f.promoterHolding != null) {
      if (f.promoterHolding > 60) score += 5;
      else if (f.promoterHolding < 25) score -= 5;
    }

    // Promoter pledge penalty (-10)
    if (f.promoterPledge != null && f.promoterPledge > 30) score -= 10;

    return Math.max(0, Math.min(100, score));
  }

  scoreValuation(f: FundamentalData, sector = "OTHER"): number {
    let score = 50;
    const sectorPe = SECTOR_PE[sector] ?? 20;

    if (f.peRatio != null) {
      const ratio = f.peRatio / sectorPe;
      if (ratio < 0.7) score = 90;
      else if (ratio < 0.9) score = 75;
      else if (ratio < 1.1) score = 60;
      else if (ratio < 1.3) score = 45;
      else if (ratio < 1.6) score = 30;
      else score = 15;
    }

    if (f.pbRatio != null) {
      if (f.pbRatio < 1) score = Math.min(100, score + 10);
      else if (f.pbRatio > 5) score = Math.max(0, score - 10);
    }

    return Math.max(0, Math.min(100, score));
  }
}

export const fundamentalsService = new FundamentalsService();
