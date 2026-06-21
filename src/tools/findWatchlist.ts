import { z } from "zod";
import { FindWatchlistInputSchema } from "../utils/validators.js";
import { marketDataService } from "../services/marketDataService.js";
import { fundamentalsService } from "../services/fundamentalsService.js";
import { technicalAnalysisService } from "../services/technicalAnalysisService.js";
import { newsService } from "../services/newsService.js";
import { riskScoringService } from "../services/riskScoringService.js";
import { corporateActionsService } from "../services/corporateActionsService.js";
import { weightsForHorizon } from "../types/scoring.js";
import type { WatchlistEntry } from "../types/report.js";
import { DISCLAIMER } from "../types/report.js";
import { getUniverseStocks } from "../data/universes.js";
import { getRotatedUniverse } from "../utils/rotationEngine.js";
import { filterRecentlyShown, saveScanHistory } from "../utils/scanHistoryStore.js";
import { appConfig } from "../config.js";
import { logToolCall } from "../utils/logger.js";
import { price, pct } from "../utils/formatters.js";
import { mapWithConcurrency } from "../utils/async.js";

type Input = z.infer<typeof FindWatchlistInputSchema>;

export async function findTodayWatchlist(rawInput: unknown): Promise<{ markdown: string; data: WatchlistEntry[] }> {
  const input = FindWatchlistInputSchema.parse(rawInput) as Input;
  logToolCall("find_today_watchlist", input);

  const universeStocks = getUniverseStocks(input.universe);
  // Rotate daily: different stock slice each day, sector-diverse
  const stocks = getRotatedUniverse({
    stocks: universeStocks,
    maxStocks: 35,
    sectorMaxPerBatch: 4,
  });

  const timeHorizon = "swing";
  const weights = weightsForHorizon(timeHorizon);

  const scored: Array<WatchlistEntry & { score: number }> = [];

  const candidates = await mapWithConcurrency(stocks, 4, async (stock) => {
    const [quote, fund, tech, news, corpActions] = await Promise.all([
      marketDataService.getStockQuote(stock.symbol),
      fundamentalsService.getFundamentals(stock.symbol, stock.sector),
      technicalAnalysisService.computeIndicators(stock.symbol),
      newsService.fetchNewsForSymbol(stock.symbol, "3d"),
      corporateActionsService.getRecentAnnouncements(stock.symbol),
    ]);

    if (!quote) return null;

    const techInd = tech ?? {
      rsi14: null, macd: null, sma20: null, sma50: null, sma100: null, sma200: null,
      bollingerBands: null, atr14: null, volumeRatio: null, trend: "SIDEWAYS" as const,
      supportLevel: null, resistanceLevel: null, relativeStrengthVsNifty: null, gapPercent: null,
    };

    const riskBreakdown = await riskScoringService.computeRiskEnriched(
      stock.symbol, fund, techInd, news, corpActions, quote.currentPrice, quote.avgVolume
    );

    // Apply risk profile filter
    if (input.riskProfile === "conservative" && riskBreakdown.riskLevel !== "LOW") return null;
    if (input.riskProfile === "balanced" && riskBreakdown.riskLevel === "VERY_HIGH") return null;

    const techScore = tech ? technicalAnalysisService.scoreTechnical(techInd, quote.currentPrice) : 50;
    const fundScore = fund ? fundamentalsService.scoreFundamentals(fund, stock.sector) : 50;
    const newsScore = newsService.scoreNewssentiment(news);
    const valuationScore = fund ? fundamentalsService.scoreValuation(fund, stock.sector) : 50;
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

    if (totalScore < 55) return null;

    const label: WatchlistEntry["label"] =
      totalScore >= 75 ? "Strong watchlist candidate"
      : totalScore >= 65 ? "Moderate watchlist candidate"
      : riskBreakdown.riskLevel === "HIGH" ? "Speculative/high-risk candidate"
      : "Needs confirmation";

    // Average Daily Value in ₹ crore
    const advCrore =
      quote.avgVolume > 0 && quote.currentPrice > 0
        ? Math.round((quote.avgVolume * quote.currentPrice) / 1e7 * 10) / 10
        : undefined;

    // Max safe position = 10% of ADV (avoid moving market against yourself)
    // For 2-3 day hold split over multiple days: can stretch to 20-30% total
    const maxSafePositionCr = advCrore != null
      ? Math.round(advCrore * 0.10 * 10) / 10
      : undefined;

    // ADV tier label for clear guidance
    const advTier = advCrore == null ? "UNKNOWN"
      : advCrore >= 200 ? "HIGHLY_LIQUID"
      : advCrore >= 100 ? "LIQUID"
      : advCrore >= 50  ? "MODERATE"
      : advCrore >= 20  ? "SMALL_CAP"
      : advCrore >= 5   ? "MICROCAP"
      : "ILLIQUID";

    // Collect event flags that were resolved inside computeRiskEnriched
    const fnoFlag = riskBreakdown.redFlags.some((f) => f.category === "F&O Ban");
    const resultTodayFlag = riskBreakdown.redFlags.some(
      (f) => f.category === "Result Event" && f.description.includes("TODAY")
    );
    const resultTomorrowFlag = riskBreakdown.redFlags.some(
      (f) => f.category === "Result Event" && f.description.includes("TOMORROW")
    );

    return {
      symbol: stock.symbol,
      companyName: quote.companyName,
      currentPrice: quote.currentPrice,
      changePercent: quote.changePercent,
      label,
      confidenceScore: Math.round(totalScore),
      riskLevel: riskBreakdown.riskLevel,
      primaryReason: techScore > fundScore ? "Technical momentum" : "Fundamental strength",
      technicalNote: tech?.trend === "BULLISH" ? "Bullish trend" : tech?.trend === "BEARISH" ? "Bearish trend" : "Neutral trend",
      fundamentalNote: fundScore > 65 ? "Sound fundamentals" : "Average fundamentals",
      newsNote: newsScore > 65 ? "Positive news" : newsScore < 40 ? "Negative news" : "Neutral news",
      redFlags: riskBreakdown.redFlags.filter((f) => f.severity !== "LOW"),
      advCrore,
      maxSafePositionCr,
      advTier,
      eventFlags: {
        fnoban: fnoFlag,
        resultsToday: resultTodayFlag,
        resultsTomorrow: resultTomorrowFlag,
      },
      score: totalScore,
    };
  });

  scored.push(...(candidates.filter((e) => e !== null) as Array<WatchlistEntry & { score: number }>));

  // Apply scan history filter: prefer stocks not shown recently
  const freshCandidates = filterRecentlyShown(
    scored.sort((a, b) => b.score - a.score),
    appConfig.excludeRecentlyShownDays,
    new Set<string>(),
    Math.min(input.maxStocks, 3)
  );

  const topCandidates = freshCandidates.slice(0, input.maxStocks);

  // Persist today's watchlist so future runs can rotate away from these
  try {
    saveScanHistory(topCandidates.map((c) => c.symbol), []);
  } catch {
    // Non-critical — don't fail the tool if history write fails
  }

  const markdown = buildWatchlistMarkdown(topCandidates, input);
  return { markdown, data: topCandidates };
}

function buildWatchlistMarkdown(
  entries: WatchlistEntry[],
  input: Input
): string {
  const header = `# Today's Watchlist Candidates
**Universe:** ${input.universe} | **Risk Profile:** ${input.riskProfile}
_These are research candidates only. Labels do not constitute investment advice._

`;

  if (entries.length === 0) {
    return header + "_No stocks meet the watchlist criteria for the current filters._\n\n> ⚠️ " + DISCLAIMER;
  }

  const rows = entries
    .map(
      (e, i) => {
        // ADV display with tier and max position
        const advEmoji = e.advTier === "HIGHLY_LIQUID" ? "✅" : e.advTier === "LIQUID" ? "✅" : e.advTier === "MODERATE" ? "⚠️" : e.advTier === "SMALL_CAP" ? "🔶" : e.advTier === "MICROCAP" ? "🔶" : "🔴";
        const advStr = e.advCrore != null
          ? ` | ADV: ₹${e.advCrore} Cr/day ${advEmoji}`
          : "";
        const eventBadges: string[] = [];
        if (e.eventFlags?.fnoban) eventBadges.push("🚫 F&O BAN");
        if (e.eventFlags?.resultsToday) eventBadges.push("📋 RESULTS TODAY");
        if (e.eventFlags?.resultsTomorrow) eventBadges.push("📋 RESULTS TOMORROW");
        const eventLine = eventBadges.length > 0 ? `\n- 🔔 **Events:** ${eventBadges.join(" | ")}` : "";

        // Max position guidance
        const positionGuidance = e.advTier === "HIGHLY_LIQUID" || e.advTier === "LIQUID"
          ? `Max position: ₹${e.maxSafePositionCr} Cr+/day (full allocation OK)`
          : e.advTier === "MODERATE"
          ? `Max position: ~₹${e.maxSafePositionCr} Cr/day (split over 2-3 days for larger)`
          : e.advTier === "SMALL_CAP"
          ? `⚠️ SMALL CAP — Max safe position: ₹${e.maxSafePositionCr} Cr (10% of ADV). Split entry over 2-3 days.`
          : e.advTier === "MICROCAP"
          ? `🔶 MICROCAP — Max safe position: ₹${e.maxSafePositionCr} Cr only. Small allocation for growth exposure.`
          : `🔴 ILLIQUID — Position sizing extremely difficult. Not recommended for large capital.`;

        return `
### ${i + 1}. ${e.companyName} (${e.symbol})
- **Price:** ${price(e.currentPrice)} | **Change:** ${pct(e.changePercent)}${advStr}
- **Position sizing:** ${positionGuidance}
- **Label:** ${e.label}
- **Confidence:** ${e.confidenceScore}/100 | **Risk:** ${e.riskLevel}
- **Primary reason:** ${e.primaryReason}
- **Technical:** ${e.technicalNote}
- **Fundamental:** ${e.fundamentalNote}
- **News:** ${e.newsNote}${eventLine}
${e.redFlags.length > 0 ? `- ⚠️ **Red flags:** ${e.redFlags.map((f) => `[${f.severity}] ${f.description}`).join("; ")}` : ""}`.trim();
      }
    )
    .join("\n\n");

  return header + rows + `\n\n---\n> ⚠️ **${DISCLAIMER}**`;
}
