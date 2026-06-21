import { z } from "zod";
import { DailyReportInputSchema } from "../utils/validators.js";
import { marketDataService } from "../services/marketDataService.js";
import { newsService } from "../services/newsService.js";
import { fundamentalsService } from "../services/fundamentalsService.js";
import { technicalAnalysisService } from "../services/technicalAnalysisService.js";
import { riskScoringService } from "../services/riskScoringService.js";
import { corporateActionsService } from "../services/corporateActionsService.js";
import { aggregateSentiment, sectorTrendFromQuotes } from "../services/sentimentService.js";
import { getUniverseStocks, groupBySector } from "../data/universes.js";
import { getRotatedUniverse } from "../utils/rotationEngine.js";
import type { DailyMarketReport, WatchlistEntry, AvoidEntry } from "../types/report.js";
import { DISCLAIMER } from "../types/report.js";
import { formatDailyReport } from "../utils/formatters.js";
import { parseDate, getMarketStatus } from "../utils/date.js";
import { weightsForHorizon } from "../types/scoring.js";
import { logToolCall } from "../utils/logger.js";
import type { SectorData } from "../types/stock.js";
import { mapWithConcurrency } from "../utils/async.js";

type Input = z.infer<typeof DailyReportInputSchema>;

export async function getDailyMarketReport(rawInput: unknown): Promise<{ markdown: string; data: DailyMarketReport }> {
  const input = DailyReportInputSchema.parse(rawInput) as Input;
  logToolCall("get_daily_market_report", input);

  const date = parseDate(input.date);
  const marketStatus = getMarketStatus();

  // Fetch market indices and macro data in parallel
  const [nifty50, sensex, bankNifty, niftyIT, macroData, marketNews] = await Promise.all([
    marketDataService.getIndexQuote("nifty50"),
    marketDataService.getIndexQuote("sensex"),
    marketDataService.getIndexQuote("bankNifty"),
    marketDataService.getIndexQuote("niftyIT"),
    marketDataService.getMacroData(),
    newsService.fetchMarketNews("today"),
  ]);

  // Determine overall market trend
  const niftyChange = nifty50?.changePercent ?? 0;
  const marketTrend = niftyChange > 0.5 ? "BULLISH" : niftyChange < -0.5 ? "BEARISH" : "SIDEWAYS";

  // Get universe stocks — rotate daily so different stocks are scanned each day
  const universeStocks = getUniverseStocks(input.universe);
  const sampleStocks = getRotatedUniverse({
    stocks: universeStocks,
    maxStocks: 30,
    sectorMaxPerBatch: 4,
  });

  // Fetch quotes for sample stocks
  const quoteMap = await marketDataService.getMultipleQuotes(
    sampleStocks.map((s) => s.symbol)
  );

  // Build sector data
  const sectorGroups = groupBySector(sampleStocks);
  const sectorDataList = await mapWithConcurrency(Array.from(sectorGroups.entries()), 4, async ([sector, stocks]) => {
    const quotes = stocks.map((s) => quoteMap.get(s.symbol)).filter(Boolean);
    const changePercents = quotes.map((q) => q!.changePercent);
    const trend = sectorTrendFromQuotes(changePercents);
    const avgChange = changePercents.length > 0
      ? changePercents.reduce((a, b) => a + b, 0) / changePercents.length
      : 0;

    const topStocks = quotes
      .sort((a, b) => (b?.changePercent ?? 0) - (a?.changePercent ?? 0))
      .slice(0, 3)
      .map((q) => q!.symbol.replace(".NS", ""));
    const weakStocks = quotes
      .sort((a, b) => (a?.changePercent ?? 0) - (b?.changePercent ?? 0))
      .slice(0, 3)
      .map((q) => q!.symbol.replace(".NS", ""));

    const sectorNews = await newsService.fetchNewsForSector(sector, "today");
    const newsImpact = aggregateSentiment(sectorNews);

    return {
      name: sector,
      trend,
      changePercent: avgChange,
      topStocks,
      weakStocks,
      newsImpact,
      riskLevel: trend === "BEARISH" ? "HIGH" : trend === "BULLISH" ? "LOW" : "MEDIUM",
    } satisfies SectorData;
  });

  // Score stocks for watchlist and avoid list
  const weights = weightsForHorizon(input.timeHorizon);
  const scoredStocks: Array<{
    symbol: string;
    companyName: string;
    currentPrice: number;
    changePercent: number;
    totalScore: number;
    riskBreakdown: ReturnType<typeof riskScoringService.computeRisk>;
    techScore: number;
    fundScore: number;
    newsScore: number;
    fund: Awaited<ReturnType<typeof fundamentalsService.getFundamentals>>;
  }> = [];

  const scoredResults = await mapWithConcurrency(sampleStocks, 4, async (stock) => {
    const quote = quoteMap.get(stock.symbol);
    if (!quote) return null;

    const [fund, tech, news, corpActions] = await Promise.all([
      fundamentalsService.getFundamentals(stock.symbol, stock.sector),
      technicalAnalysisService.computeIndicators(stock.symbol),
      newsService.fetchNewsForSymbol(stock.symbol, "3d"),
      corporateActionsService.getRecentAnnouncements(stock.symbol),
    ]);

    const techInd = tech ?? {
      rsi14: null, macd: null, sma20: null, sma50: null, sma100: null, sma200: null,
      bollingerBands: null, atr14: null, volumeRatio: null, trend: "SIDEWAYS" as const,
      supportLevel: null, resistanceLevel: null, relativeStrengthVsNifty: null, gapPercent: null,
    };

    const riskBreakdown = await riskScoringService.computeRiskEnriched(
      stock.symbol, fund, techInd, news, corpActions, quote.currentPrice, quote.avgVolume
    );
    const techScore = tech ? technicalAnalysisService.scoreTechnical(techInd, quote.currentPrice) : 50;
    const fundScore = fund ? fundamentalsService.scoreFundamentals(fund, stock.sector) : 50;
    const newsScore = newsService.scoreNewssentiment(news);
    const valuationScore = fund ? fundamentalsService.scoreValuation(fund, stock.sector) : 50;
    const riskPenalty = riskScoringService.riskPenalty(riskBreakdown);

    const sectorDataForStock = sectorDataList.find((s) => s.name === stock.sector);
    const sectorScore = sectorDataForStock
      ? (sectorDataForStock.trend === "BULLISH" ? 70 : sectorDataForStock.trend === "BEARISH" ? 30 : 50)
      : 50;

    const rawTotal = (
      techScore * weights.technical +
      fundScore * weights.fundamental +
      newsScore * weights.news +
      sectorScore * weights.sector +
      valuationScore * weights.valuation
    ) / (weights.technical + weights.fundamental + weights.news + weights.sector + weights.valuation);

    const penaltyDeduct = (riskPenalty * weights.riskPenalty) / 100;
    const totalScore = Math.max(0, Math.min(100, rawTotal - penaltyDeduct));

    return {
      symbol: stock.symbol,
      companyName: quote.companyName,
      currentPrice: quote.currentPrice,
      changePercent: quote.changePercent,
      totalScore,
      riskBreakdown,
      techScore,
      fundScore,
      newsScore,
      fund,
    };
  });

  scoredStocks.push(
    ...scoredResults.filter(
      (
        entry
      ): entry is {
        symbol: string;
        companyName: string;
        currentPrice: number;
        changePercent: number;
        totalScore: number;
        riskBreakdown: ReturnType<typeof riskScoringService.computeRisk>;
        techScore: number;
        fundScore: number;
        newsScore: number;
        fund: Awaited<ReturnType<typeof fundamentalsService.getFundamentals>>;
      } => entry !== null
    )
  );

  // Build watchlist from top-scoring stocks
  const sorted = [...scoredStocks].sort((a, b) => b.totalScore - a.totalScore);

  const watchlistCandidates: WatchlistEntry[] = sorted
    .filter((s) => s.totalScore >= 55 && s.riskBreakdown.riskLevel !== "VERY_HIGH")
    .slice(0, input.maxStocks)
    .map((s): WatchlistEntry => ({
      symbol: s.symbol,
      companyName: s.companyName,
      currentPrice: s.currentPrice,
      changePercent: s.changePercent,
      label: s.totalScore >= 75
        ? "Strong watchlist candidate"
        : s.totalScore >= 65
        ? "Moderate watchlist candidate"
        : s.riskBreakdown.riskLevel === "HIGH"
        ? "Speculative/high-risk candidate"
        : "Needs confirmation",
      confidenceScore: Math.round(s.totalScore),
      riskLevel: s.riskBreakdown.riskLevel,
      primaryReason: buildWatchReason(s.techScore, s.fundScore, s.newsScore),
      technicalNote: s.techScore > 65 ? "Favourable technical setup" : s.techScore < 40 ? "Weak technical setup" : "Neutral technical",
      fundamentalNote: s.fundScore > 65 ? "Sound fundamentals" : s.fundScore < 40 ? "Weak fundamentals" : "Average fundamentals",
      newsNote: s.newsScore > 65 ? "Positive news flow" : s.newsScore < 40 ? "Negative news flow" : "Neutral news",
      redFlags: s.riskBreakdown.redFlags.filter((f) => f.severity !== "LOW"),
    }));

  // Build avoid list from low-scoring or high-risk stocks
  const stocksToAvoid: AvoidEntry[] = sorted
    .filter((s) => s.totalScore < 40 || s.riskBreakdown.riskLevel === "VERY_HIGH")
    .slice(0, input.maxStocks)
    .map((s): AvoidEntry => ({
      symbol: s.symbol,
      companyName: s.companyName,
      currentPrice: s.currentPrice,
      changePercent: s.changePercent,
      riskLevel: s.riskBreakdown.riskLevel,
      reasons: buildAvoidReasons(s),
      redFlags: s.riskBreakdown.redFlags,
      caution: s.riskBreakdown.riskLevel === "VERY_HIGH"
        ? "High-risk setup — avoid for now, especially for conservative investors."
        : "Weak setup — needs confirmation before any research consideration.",
    }));

  // Build key news items
  const keyNewsItems = marketNews.slice(0, 8).map((n) => ({
    headline: n.sanitizedTitle,
    impact: n.sentiment,
    affectedSectors: [],
    summary: n.description ?? "",
  }));

  // Build macro risks
  const macroRisks: string[] = [];
  if (macroData.usdInr != null && macroData.usdInr > 85) macroRisks.push(`INR weakness — USD/INR at ${macroData.usdInr.toFixed(2)}`);
  if (macroData.crudeBrent != null && macroData.crudeBrent > 90) macroRisks.push(`High crude oil price ($${macroData.crudeBrent.toFixed(0)})`);
  if (macroData.usMarketTrend === "BEARISH") macroRisks.push("Negative US market cues");
  if (macroData.asianMarketTrend === "BEARISH") macroRisks.push("Negative Asian market cues");
  if (macroRisks.length === 0) macroRisks.push("No major macro risk flags identified today");

  const report: DailyMarketReport = {
    date,
    dataTimestamp: new Date(),
    marketStatus,
    universe: input.universe,
    riskProfile: input.riskProfile,
    timeHorizon: input.timeHorizon,
    marketOverview: {
      nifty50,
      sensex,
      bankNifty,
      niftyIT,
      marketBreadth: null,
      volatilityIndex: null,
      trend: marketTrend,
    },
    globalCues: macroData,
    fiiDiiActivity: null,
    sectorSummary: sectorDataList,
    watchlistCandidates,
    stocksToAvoid,
    keyNewsItems,
    keyMacroRisks: macroRisks,
    disclaimer: DISCLAIMER,
  };

  return { markdown: formatDailyReport(report), data: report };
}

function buildWatchReason(techScore: number, fundScore: number, newsScore: number): string {
  const reasons: string[] = [];
  if (techScore > 65) reasons.push("strong technical momentum");
  if (fundScore > 65) reasons.push("solid fundamentals");
  if (newsScore > 65) reasons.push("positive news sentiment");
  if (reasons.length === 0) reasons.push("composite score above threshold");
  return reasons.join(", ");
}

function buildAvoidReasons(s: {
  techScore: number;
  fundScore: number;
  newsScore: number;
  riskBreakdown: ReturnType<typeof riskScoringService.computeRisk>;
  fund: Awaited<ReturnType<typeof fundamentalsService.getFundamentals>>;
}): string[] {
  const r: string[] = [];
  if (s.techScore < 40) r.push("Weak technical setup");
  if (s.fundScore < 40) r.push("Weak fundamentals");
  if (s.newsScore < 40) r.push("Negative news flow");
  if (s.riskBreakdown.riskLevel === "VERY_HIGH") r.push("Very high overall risk");
  if (s.fund?.debtToEquity != null && s.fund.debtToEquity > 2) r.push("High debt");
  if (s.fund?.promoterPledge != null && s.fund.promoterPledge > 30) r.push("High promoter pledge");
  if (r.length === 0) r.push("Below-threshold composite score");
  return r;
}
