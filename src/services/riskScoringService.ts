import type { FundamentalData, TechnicalIndicators, NewsArticle, CorporateAction } from "../types/stock.js";
import type { RiskBreakdown, RedFlag } from "../types/scoring.js";
import type { RiskLevel } from "../types/stock.js";
import { fnoService } from "./fnoService.js";
import { resultCalendarService } from "./resultCalendarService.js";

function riskLevel(score: number): RiskLevel {
  if (score < 25) return "LOW";
  if (score < 50) return "MEDIUM";
  if (score < 75) return "HIGH";
  return "VERY_HIGH";
}

/**
 * Optional event-driven flags that the caller can supply (or leave out).
 * These come from fnoService / resultCalendarService and are injected
 * before the weighted risk score is computed.
 */
export interface ExtraRiskFlags {
  /** True if the stock is in the NSE F&O ban period today. */
  fnoban?: boolean;
  /** True if quarterly / annual results are scheduled today. */
  resultsToday?: boolean;
  /** True if quarterly / annual results are scheduled tomorrow. */
  resultsTomorrow?: boolean;
}

export class RiskScoringService {
  /**
   * Core synchronous risk computation.
   * Pass `extraFlags` when the caller has already pre-fetched F&O ban
   * status and result calendar data.  All fields are optional — omit the
   * parameter entirely for backwards-compatible behaviour.
   */
  computeRisk(
    fund: FundamentalData | null,
    tech: TechnicalIndicators | null,
    news: NewsArticle[],
    corpActions: CorporateAction[],
    currentPrice: number,
    avgVolume: number,
    extraFlags?: ExtraRiskFlags
  ): RiskBreakdown {
    const redFlags: RedFlag[] = [];

    // ── F&O Ban period ───────────────────────────────────────────────
    // Must be checked first — a ban period flag overrides normal analysis
    // signals because fresh positions cannot be opened by most traders.
    let fnoBanRisk = 0;
    if (extraFlags?.fnoban) {
      fnoBanRisk = 60;
      redFlags.push({
        category: "F&O Ban",
        description:
          "Stock is in NSE F&O ban period — fresh F&O positions not allowed; institutional activity constrained",
        severity: "HIGH",
      });
    }

    // ── Result calendar event ────────────────────────────────────────
    // Binary events — a miss or beat can gap the stock 5-15% overnight.
    let resultEventRisk = 0;
    if (extraFlags?.resultsToday) {
      resultEventRisk = 70;
      redFlags.push({
        category: "Result Event",
        description:
          "Q/Annual results announced TODAY — binary event risk; price can move sharply in either direction",
        severity: "HIGH",
      });
    } else if (extraFlags?.resultsTomorrow) {
      resultEventRisk = 50;
      redFlags.push({
        category: "Result Event",
        description:
          "Results scheduled TOMORROW — holding overnight into binary event is high risk for delivery positions",
        severity: "HIGH",
      });
    }

    // ── Debt risk (0-100) ────────────────────────────────────────────
    let debtRisk = 20;
    if (fund?.debtToEquity != null) {
      if (fund.debtToEquity > 3) { debtRisk = 90; redFlags.push({ category: "Debt", description: "Very high debt-to-equity ratio (>3)", severity: "HIGH" }); }
      else if (fund.debtToEquity > 2) { debtRisk = 70; redFlags.push({ category: "Debt", description: "High debt-to-equity ratio (>2)", severity: "MEDIUM" }); }
      else if (fund.debtToEquity > 1) debtRisk = 45;
      else if (fund.debtToEquity < 0.3) debtRisk = 10;
    }

    // ── Valuation risk (0-100) ────────────────────────────────────────
    let valuationRisk = 30;
    if (fund?.peRatio != null && fund.sectorPe != null) {
      const premiumPct = ((fund.peRatio - fund.sectorPe) / fund.sectorPe) * 100;
      if (premiumPct > 80) { valuationRisk = 85; redFlags.push({ category: "Valuation", description: `Trading at ${premiumPct.toFixed(0)}% premium to sector PE`, severity: "HIGH" }); }
      else if (premiumPct > 40) { valuationRisk = 65; redFlags.push({ category: "Valuation", description: `Trading at ${premiumPct.toFixed(0)}% premium to sector PE`, severity: "MEDIUM" }); }
      else if (premiumPct < -20) valuationRisk = 10;
    }

    // ── Volatility risk (0-100) ───────────────────────────────────────
    let volatilityRisk = 30;
    if (tech?.atr14 != null && currentPrice > 0) {
      const atrPct = (tech.atr14 / currentPrice) * 100;
      if (atrPct > 5) { volatilityRisk = 80; redFlags.push({ category: "Volatility", description: `Very high daily volatility (ATR: ${atrPct.toFixed(1)}%)`, severity: "HIGH" }); }
      else if (atrPct > 3) volatilityRisk = 60;
      else if (atrPct > 2) volatilityRisk = 45;
      else if (atrPct < 1) volatilityRisk = 15;
    }
    if (tech?.rsi14 != null && (tech.rsi14 > 75 || tech.rsi14 < 25)) {
      volatilityRisk = Math.min(100, volatilityRisk + 15);
      redFlags.push({ category: "Technical", description: `Extreme RSI (${tech.rsi14.toFixed(0)})`, severity: "MEDIUM" });
    }

    // ── Liquidity risk (0-100) ────────────────────────────────────────
    let liquidityRisk = 20;
    if (avgVolume < 50_000) { liquidityRisk = 80; redFlags.push({ category: "Liquidity", description: "Very low average daily volume (<50K shares)", severity: "HIGH" }); }
    else if (avgVolume < 200_000) { liquidityRisk = 55; redFlags.push({ category: "Liquidity", description: "Low average daily volume (<200K shares)", severity: "MEDIUM" }); }
    else if (avgVolume > 5_000_000) liquidityRisk = 5;

    // ── Governance risk (0-100) ───────────────────────────────────────
    let governanceRisk = 15;
    const hasRegAction = corpActions.some((a) =>
      a.sanitizedDescription.toLowerCase().includes("sebi") ||
      a.sanitizedDescription.toLowerCase().includes("penalty") ||
      a.sanitizedDescription.toLowerCase().includes("fraud")
    );
    const hasAuditConcern = corpActions.some((a) =>
      a.sanitizedDescription.toLowerCase().includes("auditor")
    );
    if (hasRegAction) { governanceRisk += 50; redFlags.push({ category: "Governance", description: "Regulatory action or fraud mention in recent filings", severity: "CRITICAL" }); }
    if (hasAuditConcern) { governanceRisk += 30; redFlags.push({ category: "Governance", description: "Auditor concern in recent corporate announcement", severity: "HIGH" }); }

    // ── Promoter pledge risk (0-100) ──────────────────────────────────
    let promoterPledgeRisk = 10;
    if (fund?.promoterPledge != null) {
      if (fund.promoterPledge > 50) { promoterPledgeRisk = 85; redFlags.push({ category: "Promoter", description: `Very high promoter pledge: ${fund.promoterPledge.toFixed(0)}%`, severity: "CRITICAL" }); }
      else if (fund.promoterPledge > 30) { promoterPledgeRisk = 65; redFlags.push({ category: "Promoter", description: `High promoter pledge: ${fund.promoterPledge.toFixed(0)}%`, severity: "HIGH" }); }
      else if (fund.promoterPledge > 10) promoterPledgeRisk = 40;
    }

    // ── Earnings risk (0-100) ─────────────────────────────────────────
    let earningsRisk = 25;
    if (fund?.profitGrowthYoy != null) {
      if (fund.profitGrowthYoy < -20) { earningsRisk = 80; redFlags.push({ category: "Earnings", description: `Profit declined ${Math.abs(fund.profitGrowthYoy).toFixed(0)}% YoY`, severity: "HIGH" }); }
      else if (fund.profitGrowthYoy < 0) { earningsRisk = 55; redFlags.push({ category: "Earnings", description: "Earnings declining YoY", severity: "MEDIUM" }); }
      else if (fund.profitGrowthYoy > 20) earningsRisk = 10;
    }
    if (fund?.revenueGrowthYoy != null && fund.revenueGrowthYoy < -10) {
      earningsRisk = Math.min(100, earningsRisk + 20);
      redFlags.push({ category: "Earnings", description: "Revenue declining significantly YoY", severity: "HIGH" });
    }

    // ── Sector risk ───────────────────────────────────────────────────
    const sectorRisk = 30; // placeholder; real value comes from sector sentiment

    // ── News risk (0-100) ─────────────────────────────────────────────
    let newsRisk = 20;
    const negativeNews = news.filter((a) => a.sentiment === "NEGATIVE");
    if (negativeNews.length >= 3) { newsRisk = 70; redFlags.push({ category: "News", description: `${negativeNews.length} negative news items in period`, severity: "HIGH" }); }
    else if (negativeNews.length >= 1) { newsRisk = 45; }

    // Sudden price spike without news volume
    if (tech?.volumeRatio != null && tech.volumeRatio > 3 && negativeNews.length > 0) {
      redFlags.push({ category: "Price Action", description: "Unusual volume with negative news", severity: "HIGH" });
    }

    // ── Overall weighted risk score ────────────────────────────────────
    // F&O ban and result event risks inject a separate additive component
    // (weighted at 0.10 each) and reduce the weights of the normal factors
    // proportionally when both are present.
    const hasEventRisk = fnoBanRisk > 0 || resultEventRisk > 0;
    const eventRisk = Math.max(fnoBanRisk, resultEventRisk);

    let overallRiskScore: number;
    if (hasEventRisk) {
      // Blend event risk (10% weight) with the normal factors (90% weight)
      const normalScore =
        debtRisk * 0.15 +
        valuationRisk * 0.10 +
        volatilityRisk * 0.15 +
        liquidityRisk * 0.10 +
        governanceRisk * 0.20 +
        promoterPledgeRisk * 0.15 +
        earningsRisk * 0.10 +
        sectorRisk * 0.025 +
        newsRisk * 0.075;
      overallRiskScore = normalScore * 0.90 + eventRisk * 0.10;
    } else {
      overallRiskScore =
        debtRisk * 0.15 +
        valuationRisk * 0.10 +
        volatilityRisk * 0.15 +
        liquidityRisk * 0.10 +
        governanceRisk * 0.20 +
        promoterPledgeRisk * 0.15 +
        earningsRisk * 0.10 +
        sectorRisk * 0.025 +
        newsRisk * 0.075;
    }

    return {
      debtRisk,
      valuationRisk,
      volatilityRisk,
      liquidityRisk,
      governanceRisk,
      promoterPledgeRisk,
      earningsRisk,
      sectorRisk,
      newsRisk,
      overallRiskScore: Math.round(overallRiskScore),
      riskLevel: riskLevel(overallRiskScore),
      redFlags,
    };
  }

  /**
   * Async-enriched version of computeRisk.
   *
   * Automatically fetches F&O ban status and result calendar for the
   * given symbol, then calls computeRisk with those extra flags.
   *
   * Use this in any tool that iterates over stocks — no manual fetching
   * required in the caller.
   *
   * @param symbol   Yahoo Finance symbol with exchange suffix (e.g. "SAIL.NS")
   * @param rest     Same arguments as computeRisk (fund, tech, news, …)
   */
  async computeRiskEnriched(
    symbol: string,
    fund: FundamentalData | null,
    tech: TechnicalIndicators | null,
    news: NewsArticle[],
    corpActions: CorporateAction[],
    currentPrice: number,
    avgVolume: number
  ): Promise<RiskBreakdown> {
    const nseSymbol = symbol.replace(/\.(NS|BO)$/i, "");

    // Fetch event flags in parallel — both are cached after first call
    const [isFnoBanned, resultWindow] = await Promise.all([
      fnoService.isInFnoBan(nseSymbol),
      resultCalendarService.getResultWindow(symbol),
    ]);

    return this.computeRisk(fund, tech, news, corpActions, currentPrice, avgVolume, {
      fnoban: isFnoBanned,
      resultsToday: resultWindow.today,
      resultsTomorrow: resultWindow.tomorrow,
    });
  }

  riskPenalty(breakdown: RiskBreakdown): number {
    // Returns a 0-100 penalty score (higher = more penalty on total score)
    return Math.min(100, breakdown.overallRiskScore);
  }
}

export const riskScoringService = new RiskScoringService();
