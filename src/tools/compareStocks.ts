import { z } from "zod";
import { CompareStocksInputSchema } from "../utils/validators.js";
import { marketDataService } from "../services/marketDataService.js";
import { fundamentalsService } from "../services/fundamentalsService.js";
import { technicalAnalysisService } from "../services/technicalAnalysisService.js";
import { newsService } from "../services/newsService.js";
import { riskScoringService } from "../services/riskScoringService.js";
import { corporateActionsService } from "../services/corporateActionsService.js";
import { weightsForHorizon } from "../types/scoring.js";
import type { ComparisonResult } from "../types/report.js";
import { DISCLAIMER } from "../types/report.js";
import { formatComparison, price, pct, num } from "../utils/formatters.js";
import { getStockMeta } from "../data/universes.js";
import { logToolCall } from "../utils/logger.js";

type Input = z.infer<typeof CompareStocksInputSchema>;

interface StockDataItem {
  symbol: string;
  companyName: string;
  currentPrice: number;
  changePercent: number;
  totalScore: number;
  techScore: number;
  fundScore: number;
  newsScore: number;
  valuationScore: number;
  liquidityScore: number;
  governanceScore: number;
  riskScore: number;
  riskLevel: string;
  fund: Awaited<ReturnType<typeof fundamentalsService.getFundamentals>>;
  redFlagCount: number;
}

export async function compareStocks(rawInput: unknown): Promise<{ markdown: string; data: ComparisonResult }> {
  const input = CompareStocksInputSchema.parse(rawInput) as Input;
  logToolCall("compare_stocks", input);

  const weights = weightsForHorizon(input.timeHorizon);

  const stockData: StockDataItem[] = await Promise.all(
    input.symbols.map(async (symbol) => {
      const meta = getStockMeta(symbol);
      const sector = meta?.sector ?? "OTHER";

      const [quote, fund, niftyOhlcv, news, corpActions] = await Promise.all([
        marketDataService.getStockQuote(symbol),
        fundamentalsService.getFundamentals(symbol, sector),
        marketDataService.getHistoricalOHLCV("^NSEI", 30),
        newsService.fetchNewsForSymbol(symbol, "7d"),
        corporateActionsService.getRecentAnnouncements(symbol),
      ]);

      const tech = await technicalAnalysisService.computeIndicators(symbol, niftyOhlcv);

      const techInd = tech ?? {
        rsi14: null, macd: null, sma20: null, sma50: null, sma100: null, sma200: null,
        bollingerBands: null, atr14: null, volumeRatio: null, trend: "SIDEWAYS" as const,
        supportLevel: null, resistanceLevel: null, relativeStrengthVsNifty: null, gapPercent: null,
      };

      const riskBreakdown = await riskScoringService.computeRiskEnriched(
        symbol, fund, techInd, news, corpActions, quote?.currentPrice ?? 0, quote?.avgVolume ?? 0
      );

      const techScore = tech ? technicalAnalysisService.scoreTechnical(techInd, quote?.currentPrice ?? 0) : 50;
      const fundScore = fund ? fundamentalsService.scoreFundamentals(fund, sector) : 50;
      const newsScore = newsService.scoreNewssentiment(news);
      const valuationScore = fund ? fundamentalsService.scoreValuation(fund, sector) : 50;
      const riskPenalty = riskScoringService.riskPenalty(riskBreakdown);

      const rawTotal = (
        techScore * weights.technical +
        fundScore * weights.fundamental +
        newsScore * weights.news +
        50 * weights.sector +
        valuationScore * weights.valuation
      ) / (weights.technical + weights.fundamental + weights.news + weights.sector + weights.valuation);

      const penaltyDeduct = (riskPenalty * weights.riskPenalty) / 100;
      const totalScore = Math.max(0, Math.min(100, rawTotal - penaltyDeduct));

      return {
        symbol,
        companyName: quote?.companyName ?? symbol,
        currentPrice: quote?.currentPrice ?? 0,
        changePercent: quote?.changePercent ?? 0,
        totalScore,
        techScore,
        fundScore,
        newsScore,
        valuationScore,
        liquidityScore: quote ? Math.min(100, (quote.avgVolume / 100_000) * 10) : 50,
        governanceScore: riskBreakdown.governanceRisk < 30 ? 80 : riskBreakdown.governanceRisk < 60 ? 50 : 20,
        riskScore: riskBreakdown.overallRiskScore,
        riskLevel: riskBreakdown.riskLevel,
        fund,
        redFlagCount: riskBreakdown.redFlags.length,
      };
    })
  );

  // rankByScore uses explicit type so noUncheckedIndexedAccess doesn't affect keyof
  function rankByScore(
    key: keyof StockDataItem,
    higherIsBetter = true
  ): Map<string, number> {
    const sorted = [...stockData].sort((a, b) => {
      const av = Number(a[key]);
      const bv = Number(b[key]);
      return higherIsBetter ? bv - av : av - bv;
    });
    const map = new Map<string, number>();
    sorted.forEach((s, i) => map.set(s.symbol, i + 1));
    return map;
  }

  const fundRanks = rankByScore("fundScore");
  const techRanks = rankByScore("techScore");
  const valRanks = rankByScore("valuationScore");
  const riskRanks = rankByScore("riskScore", false);
  const liquidityRanks = rankByScore("liquidityScore");
  const govRanks = rankByScore("governanceScore");
  const newsRanks = rankByScore("newsScore");

  const rankings = [...stockData]
    .sort((a, b) => b.totalScore - a.totalScore)
    .map((s, i) => ({
      rank: i + 1,
      symbol: s.symbol,
      companyName: s.companyName,
      overallScore: s.totalScore,
      fundamentalRank: fundRanks.get(s.symbol) ?? 0,
      technicalRank: techRanks.get(s.symbol) ?? 0,
      valuationRank: valRanks.get(s.symbol) ?? 0,
      riskRank: riskRanks.get(s.symbol) ?? 0,
      liquidityRank: liquidityRanks.get(s.symbol) ?? 0,
      governanceRank: govRanks.get(s.symbol) ?? 0,
      newsRank: newsRanks.get(s.symbol) ?? 0,
      summary: buildComparisonSummary(s),
      label:
        s.totalScore >= 65
          ? "WATCH" as const
          : s.totalScore < 40 || s.riskLevel === "VERY_HIGH"
          ? "AVOID" as const
          : "RESEARCH_FURTHER" as const,
    }));

  const tableHeader = buildComparisonTable(stockData);

  const result: ComparisonResult = {
    symbols: input.symbols,
    timeHorizon: input.timeHorizon,
    rankings,
    comparisonTable: tableHeader,
    disclaimer: DISCLAIMER,
  };

  return { markdown: formatComparison(result), data: result };
}

function buildComparisonTable(stockData: StockDataItem[]): string {
  const sep = stockData.map(() => "---").join("|");
  return `
## Detailed Comparison Table
| Metric | ${stockData.map((s) => s.symbol.replace(".NS", "")).join(" | ")} |
|---|${sep}|
| Price | ${stockData.map((s) => price(s.currentPrice)).join(" | ")} |
| Change | ${stockData.map((s) => pct(s.changePercent)).join(" | ")} |
| PE Ratio | ${stockData.map((s) => num(s.fund?.peRatio ?? null, 1)).join(" | ")} |
| PB Ratio | ${stockData.map((s) => num(s.fund?.pbRatio ?? null, 1)).join(" | ")} |
| ROE | ${stockData.map((s) => `${num(s.fund?.roe ?? null, 1)}%`).join(" | ")} |
| D/E Ratio | ${stockData.map((s) => num(s.fund?.debtToEquity ?? null, 2)).join(" | ")} |
| Revenue Growth | ${stockData.map((s) => pct(s.fund?.revenueGrowthYoy ?? null)).join(" | ")} |
| Profit Growth | ${stockData.map((s) => pct(s.fund?.profitGrowthYoy ?? null)).join(" | ")} |
| Promoter Hold | ${stockData.map((s) => `${num(s.fund?.promoterHolding ?? null, 1)}%`).join(" | ")} |
| Risk Level | ${stockData.map((s) => s.riskLevel).join(" | ")} |
| Red Flags | ${stockData.map((s) => s.redFlagCount.toString()).join(" | ")} |
| **Total Score** | ${stockData.map((s) => s.totalScore.toFixed(0)).join(" | ")} |
`.trim();
}

function buildComparisonSummary(s: StockDataItem): string {
  const best = s.techScore > s.fundScore ? "technical" : "fundamental";
  return `Score: ${s.totalScore.toFixed(0)}/100 | Risk: ${s.riskLevel} | Strongest: ${best} | Red flags: ${s.redFlagCount}`;
}
