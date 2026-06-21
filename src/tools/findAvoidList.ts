import { z } from "zod";
import { FindAvoidListInputSchema } from "../utils/validators.js";
import { marketDataService } from "../services/marketDataService.js";
import { fundamentalsService } from "../services/fundamentalsService.js";
import { technicalAnalysisService } from "../services/technicalAnalysisService.js";
import { newsService } from "../services/newsService.js";
import { riskScoringService } from "../services/riskScoringService.js";
import { corporateActionsService } from "../services/corporateActionsService.js";
import type { AvoidEntry } from "../types/report.js";
import { DISCLAIMER } from "../types/report.js";
import { getUniverseStocks } from "../data/universes.js";
import { getRotatedUniverse } from "../utils/rotationEngine.js";
import { saveScanHistory } from "../utils/scanHistoryStore.js";
import { logToolCall } from "../utils/logger.js";
import { price, pct } from "../utils/formatters.js";
import { mapWithConcurrency } from "../utils/async.js";

type Input = z.infer<typeof FindAvoidListInputSchema>;

export async function findStocksToAvoid(rawInput: unknown): Promise<{ markdown: string; data: AvoidEntry[] }> {
  const input = FindAvoidListInputSchema.parse(rawInput) as Input;
  logToolCall("find_stocks_to_avoid", input);

  const universeStocks = getUniverseStocks(input.universe);
  // Rotate daily: scan a different set each day
  const stocks = getRotatedUniverse({
    stocks: universeStocks,
    maxStocks: 35,
    sectorMaxPerBatch: 4,
  });

  const avoidList: Array<AvoidEntry & { riskScore: number }> = [];

  const flagged = await mapWithConcurrency(stocks, 4, async (stock) => {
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

    const reasons: string[] = [];

    // ── Event-driven reasons (checked first — highest priority) ────
    const isFnoBanned = riskBreakdown.redFlags.some((f) => f.category === "F&O Ban");
    const hasResultsToday = riskBreakdown.redFlags.some(
      (f) => f.category === "Result Event" && f.description.includes("TODAY")
    );
    const hasResultsTomorrow = riskBreakdown.redFlags.some(
      (f) => f.category === "Result Event" && f.description.includes("TOMORROW")
    );
    if (isFnoBanned) reasons.push("In F&O ban period — fresh positions not allowed");
    if (hasResultsToday) reasons.push("Results announced today — binary event risk");
    if (hasResultsTomorrow) reasons.push("Results tomorrow — overnight binary event risk");

    // Collect specific avoid reasons
    if (riskBreakdown.riskLevel === "VERY_HIGH" || riskBreakdown.riskLevel === "HIGH") {
      reasons.push(`${riskBreakdown.riskLevel} overall risk`);
    }
    if (fund?.debtToEquity != null && fund.debtToEquity > 2) reasons.push(`High debt (D/E: ${fund.debtToEquity.toFixed(1)})`);
    if (fund?.promoterPledge != null && fund.promoterPledge > 30) reasons.push(`High promoter pledge (${fund.promoterPledge.toFixed(0)}%)`);
    if (fund?.profitGrowthYoy != null && fund.profitGrowthYoy < -10) reasons.push(`Profit declining (${fund.profitGrowthYoy.toFixed(0)}% YoY)`);
    if (tech?.trend === "BEARISH") reasons.push("Bearish price trend");
    if (tech?.rsi14 != null && tech.rsi14 < 30) reasons.push(`Oversold RSI (${tech.rsi14.toFixed(0)})`);
    if (tech?.volumeRatio != null && tech.volumeRatio > 2 && news.some((n) => n.sentiment === "NEGATIVE")) reasons.push("Unusual volume with negative news");
    if (corporateActionsService.hasGovernanceConcern(corpActions)) reasons.push("Governance/regulatory concern in filings");
    if (newsService.scoreNewssentiment(news) < 35) reasons.push("Predominantly negative news");
    if (fund?.peRatio != null && fund.sectorPe != null && fund.peRatio > fund.sectorPe * 2) reasons.push(`Very expensive valuation (PE: ${fund.peRatio.toFixed(0)} vs sector: ${fund.sectorPe})`);
    if (quote.avgVolume < 50_000) reasons.push("Very low liquidity");

    if (reasons.length === 0) return null;

    return {
      symbol: stock.symbol,
      companyName: quote.companyName,
      currentPrice: quote.currentPrice,
      changePercent: quote.changePercent,
      riskLevel: riskBreakdown.riskLevel,
      reasons,
      redFlags: riskBreakdown.redFlags,
      caution: buildCautionText(riskBreakdown.riskLevel, reasons),
      riskScore: riskBreakdown.overallRiskScore,
    };
  });

  avoidList.push(...flagged.filter((entry): entry is AvoidEntry & { riskScore: number } => entry !== null));

  const topAvoid = avoidList
    .sort((a, b) => b.riskScore - a.riskScore)
    .slice(0, input.maxStocks);

  // Persist avoid list so watchlist tool can cross-check
  try {
    saveScanHistory([], topAvoid.map((e) => e.symbol));
  } catch {
    // Non-critical
  }

  const markdown = buildAvoidMarkdown(topAvoid, input);
  return { markdown, data: topAvoid };
}

function buildCautionText(riskLevel: string, reasons: string[]): string {
  if (riskLevel === "VERY_HIGH") return "Avoid for now — very high risk setup. Not suitable for any risk profile until situation improves.";
  if (reasons.some((r) => r.includes("pledge"))) return "Promoter pledge is a serious red flag. High risk of forced selling.";
  if (reasons.some((r) => r.includes("governance"))) return "Governance concern detected. Avoid until clarified.";
  if (reasons.some((r) => r.includes("debt"))) return "High debt levels increase risk of financial distress. Avoid for conservative investors.";
  return "High-risk setup — not suitable for conservative investors. Needs confirmation before research consideration.";
}

function buildAvoidMarkdown(entries: Array<AvoidEntry>, input: Input): string {
  const header = `# Stocks to Be Careful With Today
**Universe:** ${input.universe}
_These stocks have been flagged due to risk factors. This is not a sell recommendation._

`;

  if (entries.length === 0) {
    return header + "_No high-risk stocks identified in the current universe with available data._\n\n> ⚠️ " + DISCLAIMER;
  }

  const rows = entries
    .map(
      (e, i) => `
### ${i + 1}. ${e.companyName} (${e.symbol})
- **Price:** ${price(e.currentPrice)} | **Change:** ${pct(e.changePercent)}
- **Risk Level:** ${e.riskLevel}
- **Reasons:**
${e.reasons.map((r) => `  - ${r}`).join("\n")}
${e.redFlags.length > 0 ? `- ⚠️ **Red Flags:** ${e.redFlags.map((f) => `[${f.severity}] ${f.description}`).join("; ")}` : ""}
- **Caution:** _${e.caution}_`.trim()
    )
    .join("\n\n");

  return header + rows + `\n\n---\n> ⚠️ **${DISCLAIMER}**`;
}
