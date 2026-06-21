import { z } from "zod";
import { SectorSentimentInputSchema } from "../utils/validators.js";
import { marketDataService } from "../services/marketDataService.js";
import { newsService } from "../services/newsService.js";
import { aggregateSentiment, sectorTrendFromQuotes } from "../services/sentimentService.js";
import { getUniverseStocks, groupBySector } from "../data/universes.js";
import { optionChainService, formatPcrLine } from "../services/optionChainService.js";
import type { SectorSentimentReport } from "../types/report.js";
import { DISCLAIMER } from "../types/report.js";
import type { SectorData } from "../types/stock.js";
import { parseDate } from "../utils/date.js";
import { pct } from "../utils/formatters.js";
import { logToolCall } from "../utils/logger.js";

type Input = z.infer<typeof SectorSentimentInputSchema>;

export async function getSectorSentiment(rawInput: unknown): Promise<{ markdown: string; data: SectorSentimentReport }> {
  const input = SectorSentimentInputSchema.parse(rawInput) as Input;
  logToolCall("get_sector_sentiment", input);

  const date = parseDate(input.date);
  const universeStocks = getUniverseStocks("NIFTY50");
  const sectorGroups = groupBySector(universeStocks);

  // Fetch PCR in parallel with sector data — adds zero extra wall-clock time
  const pcrPromise = optionChainService.getNiftyPcr();

  const sectors: SectorData[] = [];

  for (const [sector, stocks] of sectorGroups) {
    const quotes = await Promise.all(stocks.map((s) => marketDataService.getStockQuote(s.symbol)));
    const validQuotes = quotes.filter(Boolean);

    const changePercents = validQuotes.map((q) => q!.changePercent);
    const trend = sectorTrendFromQuotes(changePercents);
    const avgChange = changePercents.length > 0
      ? changePercents.reduce((a, b) => a + b, 0) / changePercents.length
      : 0;

    const topStocks = [...validQuotes]
      .sort((a, b) => (b?.changePercent ?? 0) - (a?.changePercent ?? 0))
      .slice(0, 3)
      .map((q) => `${q!.symbol.replace(".NS", "")} (${q!.changePercent > 0 ? "+" : ""}${q!.changePercent.toFixed(1)}%)`);

    const weakStocks = [...validQuotes]
      .sort((a, b) => (a?.changePercent ?? 0) - (b?.changePercent ?? 0))
      .slice(0, 3)
      .map((q) => `${q!.symbol.replace(".NS", "")} (${q!.changePercent > 0 ? "+" : ""}${q!.changePercent.toFixed(1)}%)`);

    const sectorNews = await newsService.fetchNewsForSector(sector, "today");
    const newsImpact = aggregateSentiment(sectorNews);

    sectors.push({
      name: sector,
      trend,
      changePercent: avgChange,
      topStocks,
      weakStocks,
      newsImpact,
      riskLevel: trend === "BEARISH" ? "HIGH" : trend === "BULLISH" ? "LOW" : "MEDIUM",
    });
  }

  const strongSectors = sectors
    .filter((s) => s.trend === "BULLISH")
    .sort((a, b) => b.changePercent - a.changePercent)
    .map((s) => s.name);

  const weakSectors = sectors
    .filter((s) => s.trend === "BEARISH")
    .sort((a, b) => a.changePercent - b.changePercent)
    .map((s) => s.name);

  // Await PCR — it was already running in background during sector loop
  const pcr = await pcrPromise;

  const report: SectorSentimentReport = {
    date,
    sectors,
    strongSectors,
    weakSectors,
    disclaimer: DISCLAIMER,
  };

  return { markdown: buildSectorMarkdown(report, pcr), data: report };
}

function buildSectorMarkdown(r: SectorSentimentReport, pcr: Awaited<ReturnType<typeof optionChainService.getNiftyPcr>>): string {
  const rows = r.sectors
    .sort((a, b) => b.changePercent - a.changePercent)
    .map(
      (s) => `| ${s.name} | ${s.trend} | ${pct(s.changePercent)} | ${s.newsImpact} | ${s.riskLevel} | ${s.topStocks.slice(0, 2).join(", ")} | ${s.weakStocks.slice(0, 2).join(", ")} |`
    )
    .join("\n");

  // PCR block — shown prominently at top
  const pcrBlock = pcr
    ? `## Nifty Option Chain — Market Pulse
| Metric | Value |
|---|---|
| **PCR (OI)** | **${pcr.pcr}** — ${pcr.bias} |
| Interpretation | ${pcr.interpretation} |
| Max Pain | ₹${pcr.maxPain.toLocaleString("en-IN")} |
| Nearest Expiry | ${pcr.nearestExpiry} |
| Total Call OI | ${pcr.totalCallOI.toLocaleString("en-IN")} |
| Total Put OI | ${pcr.totalPutOI.toLocaleString("en-IN")} |
| Data fetched | ${pcr.fetchedAt} IST |

**PCR Quick Guide:** > 1.2 = Bullish (put-heavy, unwind = rally) | 0.8–1.2 = Neutral | < 0.8 = Bearish (call-heavy, overconfident)`
    : `## Nifty Option Chain — Market Pulse
_PCR data unavailable — NSE option chain could not be fetched. This does not affect sector analysis._`;

  return `
# Sector Sentiment Report
**Date:** ${r.date}

${pcrBlock}

---

## Sector Table
| Sector | Trend | Change | News | Risk | Top Stocks | Weak Stocks |
|---|---|---|---|---|---|---|
${rows}

## Strong Sectors
${r.strongSectors.length > 0 ? r.strongSectors.map((s) => `- ${s}`).join("\n") : "- None"}

## Weak Sectors
${r.weakSectors.length > 0 ? r.weakSectors.map((s) => `- ${s}`).join("\n") : "- None"}

---
> ⚠️ **${DISCLAIMER}**
`.trim();
}
