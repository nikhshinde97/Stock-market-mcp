import type { StockAnalysis, DailyMarketReport, ComparisonResult, WatchlistEntry, AvoidEntry } from "../types/report.js";
import type { RiskReport, NewsImpactReport } from "../types/report.js";
import { DISCLAIMER } from "../types/report.js";
import { formatIST, formatDataFreshness } from "./date.js";

export function pct(n: number | null | undefined): string {
  if (n == null) return "N/A";
  return `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
}

export function price(n: number | null | undefined): string {
  if (n == null) return "N/A";
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function num(n: number | null | undefined, decimals = 2): string {
  if (n == null) return "N/A";
  return n.toFixed(decimals);
}

export function formatStockAnalysis(a: StockAnalysis): string {
  return `
# Stock Research Report: ${a.companyName} (${a.symbol})

**Data timestamp:** ${formatIST(a.dataTimestamp)} IST (${formatDataFreshness(a.dataTimestamp)})
**Source:** ${a.dataSource}

## Summary
| Field | Value |
|---|---|
| Current Price | ${price(a.currentPrice)} |
| Change | ${price(a.change)} (${pct(a.changePercent)}) |
| Recommendation Label | **${a.recommendationLabel}** |
| Confidence Score | ${a.confidenceScore}/100 |
| Risk Score | ${a.riskScore}/100 |
| Risk Level | ${a.riskLevel} |
| Time Horizon | ${a.timeHorizon} |

## Scoring Breakdown
| Component | Score |
|---|---|
| Technical | ${a.componentScores.technicalScore.toFixed(1)} |
| Fundamental | ${a.componentScores.fundamentalScore.toFixed(1)} |
| News Sentiment | ${a.componentScores.newsScore.toFixed(1)} |
| Sector Strength | ${a.componentScores.sectorScore.toFixed(1)} |
| Valuation | ${a.componentScores.valuationScore.toFixed(1)} |
| Risk Penalty | -${a.componentScores.riskPenalty.toFixed(1)} |
| **Total** | **${a.componentScores.totalScore.toFixed(1)}** |

## Technical Analysis
- **Trend:** ${a.technicalSummary.trend}
- **RSI (14):** ${num(a.technicalSummary.rsi14, 1)}
- **MACD Signal:** ${a.technicalSummary.macdSignal ?? "N/A"}
- **Price vs 200 DMA:** ${a.technicalSummary.priceVsSma200 ?? "N/A"}
- **Price vs 50 DMA:** ${a.technicalSummary.priceVsSma50 ?? "N/A"}
- **Volume Signal:** ${a.technicalSummary.volumeSignal ?? "N/A"}
- **Support:** ${price(a.technicalSummary.supportLevel)}
- **Resistance:** ${price(a.technicalSummary.resistanceLevel)}
- ${a.technicalSummary.notes}

## Fundamental Analysis
- **P/E Ratio:** ${num(a.fundamentalSummary.peRatio, 1)}
- **P/B Ratio:** ${num(a.fundamentalSummary.pbRatio, 1)}
- **ROE:** ${num(a.fundamentalSummary.roe, 1)}%
- **Debt/Equity:** ${num(a.fundamentalSummary.debtToEquity, 2)}
- **Revenue Growth (YoY):** ${pct(a.fundamentalSummary.revenueGrowthYoy)}
- **Profit Growth (YoY):** ${pct(a.fundamentalSummary.profitGrowthYoy)}
- **Promoter Holding:** ${num(a.fundamentalSummary.promoterHolding, 1)}%
- **Promoter Pledge:** ${num(a.fundamentalSummary.promoterPledge, 1)}%
- ${a.fundamentalSummary.notes}

## Recent News
- **Sentiment:** ${a.newsSummary.sentiment}
${a.newsSummary.recentHeadlines.map((h) => `- ${h}`).join("\n")}

## Corporate Governance Checks
- Promoter pledge high: ${a.corporateGovernanceChecks.promoterPledgeHigh ? "⚠️ YES" : "✓ No"}
- Audit concerns: ${a.corporateGovernanceChecks.auditConcerns ? "⚠️ YES" : "✓ No"}
- Regulatory action: ${a.corporateGovernanceChecks.regulatoryAction ? "⚠️ YES" : "✓ No"}
- Management change: ${a.corporateGovernanceChecks.managementChange ? "ℹ️ YES" : "✓ No"}
${a.corporateGovernanceChecks.notes ? `- Note: ${a.corporateGovernanceChecks.notes}` : ""}

## Red Flags
${a.redFlags.length === 0 ? "- None detected" : a.redFlags.map((f) => `- **[${f.severity}]** ${f.category}: ${f.description}`).join("\n")}

## Positive Triggers
${a.positiveTriggers.length === 0 ? "- None" : a.positiveTriggers.map((t) => `- ${t}`).join("\n")}

## Negative Triggers
${a.negativeTriggers.length === 0 ? "- None" : a.negativeTriggers.map((t) => `- ${t}`).join("\n")}

## Final Research View
${a.finalResearchView}

---
> ⚠️ **${DISCLAIMER}**
`.trim();
}

export function formatDailyReport(r: DailyMarketReport): string {
  const nifty = r.marketOverview.nifty50;
  const sensex = r.marketOverview.sensex;
  const bankNifty = r.marketOverview.bankNifty;

  return `
# Indian Market Research Report
**Date:** ${r.date}
**Data Timestamp:** ${formatIST(r.dataTimestamp)} IST (${formatDataFreshness(r.dataTimestamp)})
**Market Status:** ${r.marketStatus}
**Universe:** ${r.universe} | **Risk Profile:** ${r.riskProfile} | **Time Horizon:** ${r.timeHorizon}

---

## Market Overview
| Index | Value | Change |
|---|---|---|
| Nifty 50 | ${nifty ? price(nifty.value) : "N/A"} | ${nifty ? pct(nifty.changePercent) : "N/A"} |
| Sensex | ${sensex ? price(sensex.value) : "N/A"} | ${sensex ? pct(sensex.changePercent) : "N/A"} |
| Bank Nifty | ${bankNifty ? price(bankNifty.value) : "N/A"} | ${bankNifty ? pct(bankNifty.changePercent) : "N/A"} |

**Overall Trend:** ${r.marketOverview.trend}
${r.marketOverview.marketBreadth ? `**Breadth:** ${r.marketOverview.marketBreadth.advances} ↑ / ${r.marketOverview.marketBreadth.declines} ↓ / ${r.marketOverview.marketBreadth.unchanged} →` : ""}
${r.marketOverview.volatilityIndex != null ? `**India VIX:** ${r.marketOverview.volatilityIndex.toFixed(2)}` : ""}

## Global Cues
| | Value |
|---|---|
| USD/INR | ${r.globalCues.usdInr != null ? r.globalCues.usdInr.toFixed(2) : "N/A"} |
| Brent Crude | ${r.globalCues.crudeBrent != null ? `$${r.globalCues.crudeBrent.toFixed(2)}` : "N/A"} |
| Gold | ${r.globalCues.gold != null ? `$${r.globalCues.gold.toFixed(2)}` : "N/A"} |
| US Markets | ${r.globalCues.usMarketTrend ?? "N/A"} |
| Asian Markets | ${r.globalCues.asianMarketTrend ?? "N/A"} |

${r.fiiDiiActivity ? `## FII / DII Activity (${r.fiiDiiActivity.date})
| | Net Buy/Sell |
|---|---|
| FII | ${r.fiiDiiActivity.fiiNetBuy != null ? `₹${r.fiiDiiActivity.fiiNetBuy.toFixed(0)} Cr` : "N/A"} |
| DII | ${r.fiiDiiActivity.diiNetBuy != null ? `₹${r.fiiDiiActivity.diiNetBuy.toFixed(0)} Cr` : "N/A"} |
${r.fiiDiiActivity.notes}
` : ""}

## Sector Strength
### Strong Sectors
${r.sectorSummary.filter((s) => s.trend === "BULLISH").map((s) => `- **${s.name}** (${pct(s.changePercent)}) — Top: ${s.topStocks.slice(0, 3).join(", ")}`).join("\n") || "- None identified"}

### Weak Sectors
${r.sectorSummary.filter((s) => s.trend === "BEARISH").map((s) => `- **${s.name}** (${pct(s.changePercent)}) — Weak: ${s.weakStocks.slice(0, 3).join(", ")}`).join("\n") || "- None identified"}

---

## Watchlist Candidates
${r.watchlistCandidates.length === 0 ? "_No strong candidates found for current filters._" : r.watchlistCandidates.map((w, i) => formatWatchlistEntry(w, i + 1)).join("\n\n")}

---

## Stocks to Be Careful With
${r.stocksToAvoid.length === 0 ? "_No high-risk stocks identified._" : r.stocksToAvoid.map((a, i) => formatAvoidEntry(a, i + 1)).join("\n\n")}

---

## Key News & Events
${r.keyNewsItems.map((n) => `- **[${n.impact}]** ${n.headline}${n.summary ? `\n  _${n.summary}_` : ""}`).join("\n") || "- No major news items"}

## Key Risks Today
${r.keyMacroRisks.map((r) => `- ${r}`).join("\n") || "- No specific risks flagged"}

---
> ⚠️ **${DISCLAIMER}**
`.trim();
}

function formatWatchlistEntry(w: WatchlistEntry, n: number): string {
  return `### ${n}. ${w.companyName} (${w.symbol})
- **Price:** ${price(w.currentPrice)} | **Change:** ${pct(w.changePercent)}
- **Label:** ${w.label}
- **Confidence:** ${w.confidenceScore}/100 | **Risk:** ${w.riskLevel}
- **Why worth researching:** ${w.primaryReason}
- **Technical:** ${w.technicalNote}
- **Fundamental:** ${w.fundamentalNote}
- **News:** ${w.newsNote}
${w.redFlags.length > 0 ? `- **Red Flags:** ${w.redFlags.map((f) => f.description).join("; ")}` : ""}`;
}

function formatAvoidEntry(a: AvoidEntry, n: number): string {
  return `### ${n}. ${a.companyName} (${a.symbol})
- **Price:** ${price(a.currentPrice)} | **Change:** ${pct(a.changePercent)}
- **Risk Level:** ${a.riskLevel}
- **Reasons:** ${a.reasons.join("; ")}
- **Red Flags:** ${a.redFlags.map((f) => `[${f.severity}] ${f.description}`).join("; ") || "None"}
- **Caution:** ${a.caution}`;
}

export function formatComparison(c: ComparisonResult): string {
  const rows = c.rankings.map((r) =>
    `| ${r.rank} | ${r.symbol} | ${r.overallScore.toFixed(0)} | ${r.label} | ${r.summary} |`
  );
  return `
# Stock Comparison: ${c.symbols.join(" vs ")}
**Time Horizon:** ${c.timeHorizon}

## Ranking Table
| Rank | Symbol | Score | Label | Summary |
|---|---|---|---|---|
${rows.join("\n")}

${c.comparisonTable}

---
> ⚠️ **${DISCLAIMER}**
`.trim();
}

export function formatRiskReport(r: RiskReport): string {
  const b = r.riskBreakdown;
  return `
# Risk Report: ${r.companyName} (${r.symbol})

## Risk Score Breakdown (0 = low risk, 100 = extreme risk)
| Category | Score |
|---|---|
| Debt Risk | ${b.debtRisk.toFixed(0)} |
| Valuation Risk | ${b.valuationRisk.toFixed(0)} |
| Volatility Risk | ${b.volatilityRisk.toFixed(0)} |
| Liquidity Risk | ${b.liquidityRisk.toFixed(0)} |
| Governance Risk | ${b.governanceRisk.toFixed(0)} |
| Promoter Pledge Risk | ${b.promoterPledgeRisk.toFixed(0)} |
| Earnings Risk | ${b.earningsRisk.toFixed(0)} |
| Sector Risk | ${b.sectorRisk.toFixed(0)} |
| News Risk | ${b.newsRisk.toFixed(0)} |
| **Overall Risk Score** | **${b.overallRiskScore.toFixed(0)}** |
| **Risk Level** | **${b.riskLevel}** |

## Red Flags
${b.redFlags.length === 0 ? "- None detected" : b.redFlags.map((f) => `- **[${f.severity}]** ${f.category}: ${f.description}`).join("\n")}

## Detailed Findings
${r.detailedFindings}

---
> ⚠️ **${DISCLAIMER}**
`.trim();
}

export function formatNewsImpact(n: NewsImpactReport): string {
  return `
# News Impact Report${n.symbol ? ` — ${n.symbol}` : n.sector ? ` — ${n.sector} Sector` : ""}
**Period:** ${n.dateRange}
**Aggregate Sentiment:** ${n.aggregateSentiment}

## News Items
${n.articles.map((a) => `
### ${a.headline}
- **Source:** ${a.source} | **Published:** ${a.publishedAt}
- **Sentiment:** ${a.sentiment} (${a.sentimentScore.toFixed(0)}/100)
- **Impact:** ${a.impactExplanation}
`).join("---\n") || "No news found."}

## Overall Summary
${n.overallSummary}

---
> ⚠️ **${DISCLAIMER}**
`.trim();
}
