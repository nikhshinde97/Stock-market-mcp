import { z } from "zod";
import { AnalyzeStockInputSchema } from "../utils/validators.js";
import { marketDataService } from "../services/marketDataService.js";
import { fundamentalsService } from "../services/fundamentalsService.js";
import { technicalAnalysisService } from "../services/technicalAnalysisService.js";
import { newsService } from "../services/newsService.js";
import { corporateActionsService } from "../services/corporateActionsService.js";
import { riskScoringService } from "../services/riskScoringService.js";
import { aggregateSentiment } from "../services/sentimentService.js";
import { weightsForHorizon, confidenceBand } from "../types/scoring.js";
import type { StockAnalysis } from "../types/report.js";
import { DISCLAIMER } from "../types/report.js";
import { formatStockAnalysis } from "../utils/formatters.js";
import { getStockMeta } from "../data/universes.js";
import { logToolCall } from "../utils/logger.js";

type Input = z.infer<typeof AnalyzeStockInputSchema>;

export async function analyzeStock(rawInput: unknown): Promise<{ markdown: string; data: StockAnalysis }> {
  const input = AnalyzeStockInputSchema.parse(rawInput) as Input;
  logToolCall("analyze_stock", { symbol: input.symbol, timeHorizon: input.timeHorizon });

  const meta = getStockMeta(input.symbol);
  const sector = meta?.sector ?? "OTHER";

  // Fetch all data in parallel
  const [quote, fund, niftyOhlcv, news, corpActions] = await Promise.all([
    marketDataService.getStockQuote(input.symbol),
    fundamentalsService.getFundamentals(input.symbol, sector),
    marketDataService.getHistoricalOHLCV("^NSEI", 30),
    newsService.fetchNewsForSymbol(input.symbol, "7d"),
    corporateActionsService.getRecentAnnouncements(input.symbol),
  ]);

  // computeIndicators needs niftyOhlcv to calculate relative strength vs Nifty
  const tech = await technicalAnalysisService.computeIndicators(input.symbol, niftyOhlcv);

  if (!quote) {
    return {
      markdown: `# Error\nCould not fetch quote data for ${input.symbol}. The symbol may be invalid or the data source is unavailable.\n\n> ⚠️ ${DISCLAIMER}`,
      data: buildDataInsufficient(input.symbol),
    };
  }

  const techIndicators = tech ?? {
    rsi14: null, macd: null, sma20: null, sma50: null, sma100: null, sma200: null,
    bollingerBands: null, atr14: null, volumeRatio: null, trend: "SIDEWAYS" as const,
    supportLevel: null, resistanceLevel: null, relativeStrengthVsNifty: null, gapPercent: null,
  };

  const riskBreakdown = await riskScoringService.computeRiskEnriched(
    input.symbol, fund, techIndicators, news, corpActions, quote.currentPrice, quote.avgVolume
  );

  const weights = weightsForHorizon(input.timeHorizon);

  const techScore = tech ? technicalAnalysisService.scoreTechnical(techIndicators, quote.currentPrice) : 50;
  const fundScore = fund ? fundamentalsService.scoreFundamentals(fund, sector) : 50;
  const newsScore = newsService.scoreNewssentiment(news);
  const sectorScore = 50; // neutral without full sector sweep
  const valuationScore = fund ? fundamentalsService.scoreValuation(fund, sector) : 50;
  const riskPenalty = riskScoringService.riskPenalty(riskBreakdown);

  const rawTotal =
    (techScore * weights.technical +
      fundScore * weights.fundamental +
      newsScore * weights.news +
      sectorScore * weights.sector +
      valuationScore * weights.valuation) /
    (weights.technical + weights.fundamental + weights.news + weights.sector + weights.valuation);

  const penaltyDeduct = (riskPenalty * weights.riskPenalty) / 100;
  const totalScore = Math.max(0, Math.min(100, rawTotal - penaltyDeduct));

  let label: StockAnalysis["recommendationLabel"] = "DATA_INSUFFICIENT";
  if (!fund || !tech) {
    label = "DATA_INSUFFICIENT";
  } else if (riskBreakdown.riskLevel === "VERY_HIGH") {
    label = "AVOID";
  } else if (totalScore >= 65) {
    label = "WATCH";
  } else if (totalScore >= 45) {
    label = "RESEARCH_FURTHER";
  } else {
    label = "AVOID";
  }

  const positiveTriggers: string[] = [];
  const negativeTriggers: string[] = [];

  if (tech && techIndicators.trend === "BULLISH") positiveTriggers.push("Bullish price trend");
  if (tech && techIndicators.rsi14 != null && techIndicators.rsi14 > 50 && techIndicators.rsi14 < 70) positiveTriggers.push(`RSI in healthy zone (${techIndicators.rsi14.toFixed(0)})`);
  if (fund?.roe != null && fund.roe > 15) positiveTriggers.push(`Strong ROE: ${fund.roe.toFixed(1)}%`);
  if (fund?.revenueGrowthYoy != null && fund.revenueGrowthYoy > 15) positiveTriggers.push(`Strong revenue growth: +${fund.revenueGrowthYoy.toFixed(0)}% YoY`);
  if (tech && techIndicators.relativeStrengthVsNifty != null && techIndicators.relativeStrengthVsNifty > 3) positiveTriggers.push("Outperforming Nifty 50 on relative strength");

  if (tech && techIndicators.trend === "BEARISH") negativeTriggers.push("Bearish price trend");
  if (fund?.debtToEquity != null && fund.debtToEquity > 2) negativeTriggers.push(`High debt-to-equity: ${fund.debtToEquity.toFixed(1)}`);
  if (fund?.profitGrowthYoy != null && fund.profitGrowthYoy < 0) negativeTriggers.push("Declining profits YoY");

  const newsSentiment = aggregateSentiment(news);

  const macdSignal = techIndicators.macd
    ? techIndicators.macd.histogram > 0 ? "BULLISH" : techIndicators.macd.histogram < 0 ? "BEARISH" : "NEUTRAL"
    : null;

  const confidenceLabel = confidenceBand(totalScore);
  const riskProfileNote = input.riskProfile === "conservative" && riskBreakdown.riskLevel !== "LOW"
    ? " Note: This stock may not be suitable for conservative investors."
    : "";

  const finalView = buildFinalView(label, totalScore, riskBreakdown.riskLevel, riskBreakdown.redFlags.length, confidenceLabel, riskProfileNote);

  const analysis: StockAnalysis = {
    symbol: input.symbol,
    companyName: quote.companyName,
    currentPrice: quote.currentPrice,
    change: quote.change,
    changePercent: quote.changePercent,
    recommendationLabel: label,
    confidenceScore: Math.round(totalScore),
    riskScore: riskBreakdown.overallRiskScore,
    riskLevel: riskBreakdown.riskLevel,
    timeHorizon: input.timeHorizon,
    technicalSummary: {
      trend: techIndicators.trend,
      rsi14: techIndicators.rsi14,
      macdSignal,
      priceVsSma200: techIndicators.sma200 ? (quote.currentPrice > techIndicators.sma200 ? "ABOVE" : "BELOW") : null,
      priceVsSma50: techIndicators.sma50 ? (quote.currentPrice > techIndicators.sma50 ? "ABOVE" : "BELOW") : null,
      volumeSignal: techIndicators.volumeRatio != null
        ? techIndicators.volumeRatio > 1.5 ? "HIGH" : techIndicators.volumeRatio < 0.7 ? "LOW" : "AVERAGE"
        : null,
      supportLevel: techIndicators.supportLevel,
      resistanceLevel: techIndicators.resistanceLevel,
      notes: (() => {
        const advCrore =
          quote.avgVolume > 0 && quote.currentPrice > 0
            ? `ADV: ₹${Math.round((quote.avgVolume * quote.currentPrice) / 1e7 * 10) / 10} Cr/day (${quote.avgVolume.toLocaleString()} shares avg)`
            : null;
        if (!tech) return "⚠️ Insufficient price history for technical analysis.";
        return advCrore ?? "";
      })(),
    },
    fundamentalSummary: {
      peRatio: fund?.peRatio ?? null,
      pbRatio: fund?.pbRatio ?? null,
      roe: fund?.roe ?? null,
      debtToEquity: fund?.debtToEquity ?? null,
      revenueGrowthYoy: fund?.revenueGrowthYoy ?? null,
      profitGrowthYoy: fund?.profitGrowthYoy ?? null,
      promoterHolding: fund?.promoterHolding ?? null,
      promoterPledge: fund?.promoterPledge ?? null,
      notes: fund ? "" : "⚠️ Fundamental data unavailable.",
    },
    newsSummary: {
      recentHeadlines: news.slice(0, 5).map((n) => n.sanitizedTitle),
      sentiment: newsSentiment,
      keyEvents: corpActions.slice(0, 3).map((a) => a.sanitizedDescription),
    },
    corporateGovernanceChecks: {
      promoterPledgeHigh: (fund?.promoterPledge ?? 0) > 30,
      auditConcerns: corporateActionsService.hasGovernanceConcern(corpActions),
      regulatoryAction: riskBreakdown.redFlags.some((f) => f.category === "Governance"),
      managementChange: corporateActionsService.hasManagementChange(corpActions),
      notes: "",
    },
    componentScores: {
      technicalScore: techScore,
      fundamentalScore: fundScore,
      newsScore,
      sectorScore,
      valuationScore,
      riskPenalty: penaltyDeduct,
      totalScore,
    },
    redFlags: riskBreakdown.redFlags,
    positiveTriggers,
    negativeTriggers,
    finalResearchView: finalView,
    dataTimestamp: new Date(),
    dataSource: "Yahoo Finance + NewsAPI",
  };

  return { markdown: formatStockAnalysis(analysis), data: analysis };
}

function buildFinalView(
  label: StockAnalysis["recommendationLabel"],
  score: number,
  riskLevel: string,
  redFlagCount: number,
  confidence: string,
  riskNote: string
): string {
  const views: Record<StockAnalysis["recommendationLabel"], string> = {
    WATCH: `This stock appears to be a **watchlist candidate** based on the current scoring (${score.toFixed(0)}/100, ${confidence}). Risk level: ${riskLevel}. ${redFlagCount > 0 ? `${redFlagCount} red flag(s) detected — verify before adding to any portfolio.` : "No major red flags detected."} ${riskNote} This is worth researching further with your own analysis.`,
    AVOID: `This stock has a **high-risk or weak setup** (score: ${score.toFixed(0)}/100, ${confidence}). Risk level: ${riskLevel}. ${redFlagCount > 0 ? `${redFlagCount} red flag(s) detected.` : ""} Consider avoiding until the situation improves. Not suitable for conservative investors.`,
    RESEARCH_FURTHER: `This stock shows **mixed signals** (score: ${score.toFixed(0)}/100, ${confidence}). Risk level: ${riskLevel}. Neither a clear watchlist candidate nor an avoid. Needs more confirmation — consider monitoring with a tighter filter. ${riskNote}`,
    DATA_INSUFFICIENT: `Insufficient data to form a reliable research view. Scores may be based on partial data only. Please verify data sources and retry.`,
  };
  return views[label] ?? views.DATA_INSUFFICIENT;
}

function buildDataInsufficient(symbol: string): StockAnalysis {
  return {
    symbol,
    companyName: symbol,
    currentPrice: 0,
    change: 0,
    changePercent: 0,
    recommendationLabel: "DATA_INSUFFICIENT",
    confidenceScore: 0,
    riskScore: 0,
    riskLevel: "MEDIUM",
    timeHorizon: "swing",
    technicalSummary: { trend: "SIDEWAYS", rsi14: null, macdSignal: null, priceVsSma200: null, priceVsSma50: null, volumeSignal: null, supportLevel: null, resistanceLevel: null, notes: "No data" },
    fundamentalSummary: { peRatio: null, pbRatio: null, roe: null, debtToEquity: null, revenueGrowthYoy: null, profitGrowthYoy: null, promoterHolding: null, promoterPledge: null, notes: "No data" },
    newsSummary: { recentHeadlines: [], sentiment: "NEUTRAL", keyEvents: [] },
    corporateGovernanceChecks: { promoterPledgeHigh: false, auditConcerns: false, regulatoryAction: false, managementChange: false, notes: "No data" },
    componentScores: { technicalScore: 0, fundamentalScore: 0, newsScore: 0, sectorScore: 0, valuationScore: 0, riskPenalty: 0, totalScore: 0 },
    redFlags: [],
    positiveTriggers: [],
    negativeTriggers: [],
    finalResearchView: "Data insufficient to provide a research view.",
    dataTimestamp: new Date(),
    dataSource: "N/A",
  };
}
