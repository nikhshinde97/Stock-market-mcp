/**
 * analyze_external_market_news
 *
 * Accepts raw news headlines/snippets (typically fetched by the web-search MCP)
 * and identifies which NSE stocks are mentioned. Then runs a quick risk + technical
 * check on each identified stock and buckets them:
 *
 *   NEWS_CATALYST_WATCH — stock mentioned positively + decent setup
 *   RESEARCH_FURTHER    — stock mentioned, mixed/unclear signals
 *   AVOID_FOR_NOW       — stock mentioned but high risk or negative news
 *   DATA_INSUFFICIENT   — stock identified but no market data available
 *
 * This is the bridge between the web-search MCP and the analysis pipeline.
 * All outputs carry the SEBI disclaimer. No "buy/sell" language ever.
 */

import { z } from "zod";
import { AnalyzeExternalMarketNewsInputSchema } from "../utils/validators.js";
import { extractStockCandidatesFromNews, deduplicateCandidates } from "../utils/newsCandidateExtractor.js";
import { getUniverseStocks } from "../data/universes.js";
import { marketDataService } from "../services/marketDataService.js";
import { technicalAnalysisService } from "../services/technicalAnalysisService.js";
import { riskScoringService } from "../services/riskScoringService.js";
import { newsService } from "../services/newsService.js";
import { fundamentalsService } from "../services/fundamentalsService.js";
import { corporateActionsService } from "../services/corporateActionsService.js";
import { sanitiseExternalText } from "../utils/validators.js";
import { DISCLAIMER } from "../types/report.js";
import { logToolCall } from "../utils/logger.js";
import { price, pct } from "../utils/formatters.js";
import { mapWithConcurrency } from "../utils/async.js";

type Input = z.infer<typeof AnalyzeExternalMarketNewsInputSchema>;

type OutputLabel =
  | "NEWS_CATALYST_WATCH"
  | "RESEARCH_FURTHER"
  | "AVOID_FOR_NOW"
  | "DATA_INSUFFICIENT";

interface AnalysisEntry {
  symbol: string;
  companyName: string;
  label: OutputLabel;
  currentPrice: number | null;
  changePercent: number | null;
  riskLevel: string;
  matchedTerm: string;
  matchType: string;
  confidence: number;
  newsCount: number;
  technicalTrend: string;
  rsiValue: number | null;
  redFlagCount: number;
  redFlagSeverityMax: string;
  reasonSummary: string;
}

export async function analyzeExternalMarketNews(
  rawInput: unknown
): Promise<{ markdown: string; data: AnalysisEntry[] }> {
  const input = AnalyzeExternalMarketNewsInputSchema.parse(rawInput) as Input;
  logToolCall("analyze_external_market_news", {
    newsItemCount: input.newsItems.length,
    universe: input.universe,
  });

  // Sanitise all incoming news text (treat as untrusted external input)
  const safeNewsItems = input.newsItems.map((item) => ({
    title: sanitiseExternalText(item.title, 300),
    body: item.body ? sanitiseExternalText(item.body, 500) : undefined,
    url: item.url,
  }));

  // Get universe for matching
  const universe = getUniverseStocks(input.universe);

  // Extract stock candidates from headlines
  const rawCandidates = extractStockCandidatesFromNews(safeNewsItems, universe);
  const candidates = deduplicateCandidates(rawCandidates).slice(0, input.maxStocks);

  if (candidates.length === 0) {
    return {
      markdown: buildEmptyMarkdown(input, safeNewsItems.length),
      data: [],
    };
  }

  // Analyze each identified stock
  const results = await mapWithConcurrency(candidates, 4, async (candidate): Promise<AnalysisEntry> => {
    try {
      const [quote, tech, internalNews, fund, corpActions] = await Promise.all([
        marketDataService.getStockQuote(candidate.symbol),
        technicalAnalysisService.computeIndicators(candidate.symbol),
        newsService.fetchNewsForSymbol(candidate.symbol, "3d"),
        fundamentalsService.getFundamentals(
          candidate.symbol,
          universe.find((s) => s.symbol === candidate.symbol)?.sector ?? "OTHER"
        ),
        corporateActionsService.getRecentAnnouncements(candidate.symbol),
      ]);

      if (!quote) {
        return {
          symbol: candidate.symbol,
          companyName: candidate.companyName,
          label: "DATA_INSUFFICIENT" as OutputLabel,
          currentPrice: null,
          changePercent: null,
          riskLevel: "UNKNOWN",
          matchedTerm: candidate.matchedTerm,
          matchType: candidate.matchType,
          confidence: candidate.confidence,
          newsCount: candidate.sourceItems.length,
          technicalTrend: "UNKNOWN",
          rsiValue: null,
          redFlagCount: 0,
          redFlagSeverityMax: "NONE",
          reasonSummary: "No market data available — cannot analyse.",
        } satisfies AnalysisEntry;
      }

      const techInd = tech ?? {
        rsi14: null, macd: null, sma20: null, sma50: null, sma100: null, sma200: null,
        bollingerBands: null, atr14: null, volumeRatio: null, trend: "SIDEWAYS" as const,
        supportLevel: null, resistanceLevel: null, relativeStrengthVsNifty: null, gapPercent: null,
      };

      const riskBreakdown = await riskScoringService.computeRiskEnriched(
        candidate.symbol, fund, techInd, internalNews, corpActions, quote.currentPrice, quote.avgVolume
      );
      const newsScore = newsService.scoreNewssentiment(internalNews);
      const techScore = tech
        ? technicalAnalysisService.scoreTechnical(techInd, quote.currentPrice)
        : 50;

      const highFlags = riskBreakdown.redFlags.filter(
        (f) => f.severity === "HIGH" || f.severity === "CRITICAL"
      );
      const maxSeverity = riskBreakdown.redFlags.reduce<string>((acc, f) => {
        const order = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1, NONE: 0 };
        return (order[f.severity as keyof typeof order] ?? 0) >
          (order[acc as keyof typeof order] ?? 0)
          ? f.severity
          : acc;
      }, "NONE");

      // Determine label
      let label: OutputLabel;
      let reasonSummary: string;

      if (riskBreakdown.riskLevel === "VERY_HIGH" || highFlags.length >= 2) {
        label = "AVOID_FOR_NOW";
        reasonSummary = `Risk: ${riskBreakdown.riskLevel}. Flags: ${highFlags.map((f) => f.description).join("; ") || "High risk setup"}`;
      } else if (newsScore >= 60 && techScore >= 55 && riskBreakdown.riskLevel !== "HIGH") {
        label = "NEWS_CATALYST_WATCH";
        reasonSummary = `Positive news + ${tech?.trend ?? "neutral"} technical trend. RSI ${techInd.rsi14?.toFixed(0) ?? "N/A"}.`;
      } else if (riskBreakdown.riskLevel === "LOW" || riskBreakdown.riskLevel === "MEDIUM") {
        label = "RESEARCH_FURTHER";
        reasonSummary = `Mentioned in news (${candidate.matchType} match). Mixed signals — needs deeper check.`;
      } else {
        label = "AVOID_FOR_NOW";
        reasonSummary = `High risk setup (${riskBreakdown.riskLevel}). Confirm before considering.`;
      }

      return {
        symbol: candidate.symbol,
        companyName: candidate.companyName,
        label,
        currentPrice: quote.currentPrice,
        changePercent: quote.changePercent,
        riskLevel: riskBreakdown.riskLevel,
        matchedTerm: candidate.matchedTerm,
        matchType: candidate.matchType,
        confidence: candidate.confidence,
        newsCount: candidate.sourceItems.length,
        technicalTrend: tech?.trend ?? "SIDEWAYS",
        rsiValue: techInd.rsi14,
        redFlagCount: riskBreakdown.redFlags.length,
        redFlagSeverityMax: maxSeverity,
        reasonSummary,
      } satisfies AnalysisEntry;
    } catch {
      return {
        symbol: candidate.symbol,
        companyName: candidate.companyName,
        label: "DATA_INSUFFICIENT" as OutputLabel,
        currentPrice: null,
        changePercent: null,
        riskLevel: "UNKNOWN",
        matchedTerm: candidate.matchedTerm,
        matchType: candidate.matchType,
        confidence: candidate.confidence,
        newsCount: candidate.sourceItems.length,
        technicalTrend: "UNKNOWN",
        rsiValue: null,
        redFlagCount: 0,
        redFlagSeverityMax: "NONE",
        reasonSummary: "Analysis failed — data unavailable.",
      } satisfies AnalysisEntry;
    }
  });

  const nonNull = results as AnalysisEntry[];
  const markdown = buildMarkdown(nonNull, input, safeNewsItems.length);
  return { markdown, data: nonNull };
}

function buildEmptyMarkdown(input: Input, newsCount: number): string {
  return `# News-Driven Stock Analysis
**Input news items:** ${newsCount} | **Universe:** ${input.universe}

_No Indian NSE stocks were identified in the provided headlines._

Possible reasons:
- Headlines are about global markets / commodities only
- Stock names were not in the universe (try NIFTY500 for broader coverage)
- Headlines are too generic (e.g. "market falls 1%")

> ⚠️ **${DISCLAIMER}**`;
}

function buildMarkdown(entries: AnalysisEntry[], input: Input, newsCount: number): string {
  const catalysts = entries.filter((e) => e.label === "NEWS_CATALYST_WATCH");
  const research = entries.filter((e) => e.label === "RESEARCH_FURTHER");
  const avoid = entries.filter((e) => e.label === "AVOID_FOR_NOW");
  const noData = entries.filter((e) => e.label === "DATA_INSUFFICIENT");

  const lines: string[] = [
    `# News-Driven Stock Analysis`,
    `**Input:** ${newsCount} news items | **Universe:** ${input.universe} | **Stocks identified:** ${entries.length}`,
    `_Stocks extracted from news headlines and cross-checked against market data._`,
    ``,
  ];

  if (catalysts.length > 0) {
    lines.push(`## 🟢 NEWS_CATALYST_WATCH (${catalysts.length})`);
    lines.push(`_Mentioned in news with favourable technical/risk setup — worth researching further._`);
    lines.push(``);
    for (const e of catalysts) {
      lines.push(formatEntry(e));
    }
  }

  if (research.length > 0) {
    lines.push(`## 🟡 RESEARCH_FURTHER (${research.length})`);
    lines.push(`_Mentioned in news but signals are mixed — needs deeper analysis before considering._`);
    lines.push(``);
    for (const e of research) {
      lines.push(formatEntry(e));
    }
  }

  if (avoid.length > 0) {
    lines.push(`## 🔴 AVOID_FOR_NOW (${avoid.length})`);
    lines.push(`_High-risk setup or negative news — not suitable for current entry._`);
    lines.push(``);
    for (const e of avoid) {
      lines.push(formatEntry(e));
    }
  }

  if (noData.length > 0) {
    lines.push(`## ⚪ DATA_INSUFFICIENT (${noData.length})`);
    for (const e of noData) {
      lines.push(`- **${e.companyName}** (${e.symbol}) — matched via "${e.matchedTerm}" — ${e.reasonSummary}`);
    }
    lines.push(``);
  }

  lines.push(`---`);
  lines.push(`> ⚠️ **${DISCLAIMER}**`);

  return lines.join("\n");
}

function formatEntry(e: AnalysisEntry): string {
  const priceStr = e.currentPrice != null ? price(e.currentPrice) : "N/A";
  const chgStr = e.changePercent != null ? pct(e.changePercent) : "N/A";
  const rsiStr = e.rsiValue != null ? e.rsiValue.toFixed(0) : "N/A";
  const confidencePct = Math.round(e.confidence * 100);

  return [
    `### ${e.companyName} (${e.symbol})`,
    `- **Price:** ${priceStr} | **Change:** ${chgStr} | **Risk:** ${e.riskLevel}`,
    `- **Match:** "${e.matchedTerm}" (${e.matchType}, ${confidencePct}% confidence) | News mentions: ${e.newsCount}`,
    `- **Technical:** ${e.technicalTrend} | RSI: ${rsiStr}`,
    `- **Red Flags:** ${e.redFlagCount} total | Max severity: ${e.redFlagSeverityMax}`,
    `- **Summary:** ${e.reasonSummary}`,
    ``,
  ].join("\n");
}
