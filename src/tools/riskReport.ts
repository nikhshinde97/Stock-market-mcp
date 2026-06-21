import { z } from "zod";
import { RiskReportInputSchema } from "../utils/validators.js";
import { marketDataService } from "../services/marketDataService.js";
import { fundamentalsService } from "../services/fundamentalsService.js";
import { technicalAnalysisService } from "../services/technicalAnalysisService.js";
import { newsService } from "../services/newsService.js";
import { riskScoringService } from "../services/riskScoringService.js";
import { corporateActionsService } from "../services/corporateActionsService.js";
import type { RiskReport } from "../types/report.js";
import { DISCLAIMER } from "../types/report.js";
import { formatRiskReport } from "../utils/formatters.js";
import { getStockMeta } from "../data/universes.js";
import { logToolCall } from "../utils/logger.js";
import { num } from "../utils/formatters.js";

type Input = z.infer<typeof RiskReportInputSchema>;

export async function getRiskReport(rawInput: unknown): Promise<{ markdown: string; data: RiskReport }> {
  const input = RiskReportInputSchema.parse(rawInput) as Input;
  logToolCall("get_risk_report", { symbol: input.symbol });

  const meta = getStockMeta(input.symbol);
  const sector = meta?.sector ?? "OTHER";

  const [quote, fund, tech, news, corpActions] = await Promise.all([
    marketDataService.getStockQuote(input.symbol),
    fundamentalsService.getFundamentals(input.symbol, sector),
    technicalAnalysisService.computeIndicators(input.symbol),
    newsService.fetchNewsForSymbol(input.symbol, "7d"),
    corporateActionsService.getRecentAnnouncements(input.symbol),
  ]);

  if (!quote) {
    return {
      markdown: `# Risk Report Error\nCould not fetch data for ${input.symbol}.\n\n> ⚠️ ${DISCLAIMER}`,
      data: {
        symbol: input.symbol,
        companyName: input.symbol,
        riskBreakdown: {
          debtRisk: 0, valuationRisk: 0, volatilityRisk: 0, liquidityRisk: 0,
          governanceRisk: 0, promoterPledgeRisk: 0, earningsRisk: 0, sectorRisk: 0, newsRisk: 0,
          overallRiskScore: 0, riskLevel: "MEDIUM", redFlags: [],
        },
        detailedFindings: "No data available.",
        disclaimer: DISCLAIMER,
      },
    };
  }

  const techInd = tech ?? {
    rsi14: null, macd: null, sma20: null, sma50: null, sma100: null, sma200: null,
    bollingerBands: null, atr14: null, volumeRatio: null, trend: "SIDEWAYS" as const,
    supportLevel: null, resistanceLevel: null, relativeStrengthVsNifty: null, gapPercent: null,
  };

  const riskBreakdown = await riskScoringService.computeRiskEnriched(
    input.symbol, fund, techInd, news, corpActions, quote.currentPrice, quote.avgVolume
  );

  const findings = buildDetailedFindings(quote.companyName, fund, tech, riskBreakdown, corpActions);

  const report: RiskReport = {
    symbol: input.symbol,
    companyName: quote.companyName,
    riskBreakdown,
    detailedFindings: findings,
    disclaimer: DISCLAIMER,
  };

  return { markdown: formatRiskReport(report), data: report };
}

function buildDetailedFindings(
  name: string,
  fund: Awaited<ReturnType<typeof fundamentalsService.getFundamentals>>,
  tech: Awaited<ReturnType<typeof technicalAnalysisService.computeIndicators>>,
  risk: ReturnType<typeof riskScoringService.computeRisk>,
  corpActions: Awaited<ReturnType<typeof corporateActionsService.getRecentAnnouncements>>
): string {
  const lines: string[] = [`**${name}** — Risk analysis as of ${new Date().toLocaleDateString("en-IN")}`];

  lines.push("\n**Debt & Financial Health**");
  if (fund?.debtToEquity != null) lines.push(`- Debt-to-equity: ${num(fund.debtToEquity, 2)} ${fund.debtToEquity > 2 ? "⚠️ High" : "✓"}`);
  if (fund?.roe != null) lines.push(`- ROE: ${num(fund.roe, 1)}% ${fund.roe < 10 ? "⚠️ Low" : "✓"}`);
  if (fund?.freeCashFlow != null) lines.push(`- Free cash flow: ₹${(fund.freeCashFlow / 1e7).toFixed(0)} Cr`);

  lines.push("\n**Promoter & Ownership Risk**");
  if (fund?.promoterHolding != null) lines.push(`- Promoter holding: ${num(fund.promoterHolding, 1)}%`);
  if (fund?.promoterPledge != null) lines.push(`- Promoter pledge: ${num(fund.promoterPledge, 1)}% ${fund.promoterPledge > 30 ? "⚠️ High" : "✓"}`);
  if (fund?.fiiHolding != null) lines.push(`- FII/Institutional holding: ${num(fund.fiiHolding, 1)}%`);

  lines.push("\n**Valuation Risk**");
  if (fund?.peRatio != null && fund.sectorPe != null) {
    const premium = ((fund.peRatio - fund.sectorPe) / fund.sectorPe * 100).toFixed(0);
    lines.push(`- P/E: ${num(fund.peRatio, 1)} vs Sector PE: ${fund.sectorPe} (${Number(premium) > 0 ? "+" : ""}${premium}%)`);
  }
  if (fund?.pbRatio != null) lines.push(`- P/B: ${num(fund.pbRatio, 1)}`);

  lines.push("\n**Technical Risk**");
  if (tech) {
    lines.push(`- Trend: ${tech.trend}`);
    if (tech.atr14 != null) lines.push(`- ATR (14): ${num(tech.atr14, 2)} (daily volatility)`);
    if (tech.rsi14 != null) lines.push(`- RSI (14): ${num(tech.rsi14, 1)} ${tech.rsi14 > 70 ? "⚠️ Overbought" : tech.rsi14 < 30 ? "⚠️ Oversold" : "✓"}`);
  }

  if (corpActions.length > 0) {
    lines.push("\n**Recent Corporate Actions**");
    corpActions.slice(0, 5).forEach((a) => lines.push(`- ${a.sanitizedDescription}`));
  }

  if (risk.redFlags.length > 0) {
    lines.push("\n**Summary of Red Flags**");
    risk.redFlags.forEach((f) => lines.push(`- [${f.severity}] ${f.category}: ${f.description}`));
  }

  return lines.join("\n");
}
