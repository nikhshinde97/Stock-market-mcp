/**
 * get_option_chain
 *
 * Standalone Nifty option chain analysis tool.
 *
 * Returns:
 *   • PCR (Put-Call Ratio) — market direction bias
 *   • Max Pain — strike where market gravitates on expiry
 *   • Top 5 Call OI strikes — these are KEY RESISTANCE levels
 *   • Top 5 Put OI strikes — these are KEY SUPPORT levels
 *   • Nearest expiry date + all expiry dates
 *   • Total Call/Put OI
 *
 * Why OI strikes matter for delivery trading:
 *   - Heavy Call OI at a strike = option writers DEFEND that level
 *     → price struggles to move above it (resistance)
 *   - Heavy Put OI at a strike = option writers DEFEND that level
 *     → price finds support near it (support)
 *   - Max Pain = where the index tends to gravitate ON expiry day
 *     (significant mainly on Thursday weekly expiry)
 *
 * Availability:
 *   - Works on home networks / non-corporate connections
 *   - On corporate networks: NSE blocks the request (Cloudflare)
 *     → tool returns "data unavailable" gracefully (fail-open)
 *
 * Data source: NSE option chain API (live, 20-min cache)
 */

import { optionChainService } from "../services/optionChainService.js";
import { DISCLAIMER } from "../types/report.js";
import { logToolCall } from "../utils/logger.js";

export async function getOptionChain(_rawInput: unknown): Promise<{ markdown: string; data: unknown }> {
  logToolCall("get_option_chain", {});

  const pcr = await optionChainService.getNiftyPcr();

  if (!pcr) {
    return {
      markdown: `# Nifty Option Chain

## ⚠️ Data Unavailable

NSE option chain could not be fetched.

**Common causes:**
- Corporate network / proxy blocking NSE API (Cloudflare protection)
- NSE market is closed (pre-open or after hours)
- Temporary NSE API outage

**Workaround:** Run this tool from a home network or mobile hotspot.
The rest of your analysis (watchlist, sectors, stocks) is NOT affected — this tool fails open.

---
> ⚠️ **${DISCLAIMER}**`,
      data: null,
    };
  }

  const biasEmoji = pcr.bias === "BULLISH" ? "🟢" : pcr.bias === "BEARISH" ? "🔴" : "🟡";

  const lines: string[] = [
    `# Nifty 50 Option Chain Analysis`,
    `**Data fetched:** ${pcr.fetchedAt} IST | **Nearest Expiry:** ${pcr.nearestExpiry}`,
    ``,
    `## Market Pulse`,
    `| Metric | Value |`,
    `|---|---|`,
    `| **PCR (OI)** | **${pcr.pcr}** ${biasEmoji} — **${pcr.bias}** |`,
    `| Interpretation | ${pcr.interpretation} |`,
    `| **Max Pain** | **₹${pcr.maxPain.toLocaleString("en-IN")}** |`,
    `| ATM Strike (approx) | ₹${pcr.atmStrike.toLocaleString("en-IN")} |`,
    `| Total Call OI | ${pcr.totalCallOI.toLocaleString("en-IN")} lots |`,
    `| Total Put OI | ${pcr.totalPutOI.toLocaleString("en-IN")} lots |`,
    ``,
    `**PCR Guide:** > 1.2 = Bullish (put-heavy → unwind = rally) | 0.8–1.2 = Neutral | < 0.8 = Bearish (call-heavy = overconfident market)`,
    ``,
    `---`,
    ``,
    `## 🔴 KEY RESISTANCE LEVELS (Top Call OI Strikes)`,
    `_Option writers have maximum exposure here — price struggles to move ABOVE these levels_`,
    ``,
    `| Rank | Strike Price | Call OI | What it means |`,
    `|---|---|---|---|`,
  ];

  pcr.topCallStrikes.forEach((s, i) => {
    const dist = pcr.atmStrike > 0
      ? `${s.strikePrice > pcr.atmStrike ? "+" : ""}${((s.strikePrice - pcr.atmStrike) / pcr.atmStrike * 100).toFixed(1)}% from ATM`
      : "";
    lines.push(`| ${i + 1} | **₹${s.strikePrice.toLocaleString("en-IN")}** | ${s.oiLabel} | ${i === 0 ? "🔴 Strongest resistance" : i === 1 ? "🟠 Strong resistance" : "Resistance zone"} ${dist} |`);
  });

  lines.push(``, `---`, ``);
  lines.push(`## 🟢 KEY SUPPORT LEVELS (Top Put OI Strikes)`);
  lines.push(`_Option writers have maximum exposure here — price finds SUPPORT near these levels_`);
  lines.push(``);
  lines.push(`| Rank | Strike Price | Put OI | What it means |`);
  lines.push(`|---|---|---|---|`);

  pcr.topPutStrikes.forEach((s, i) => {
    const dist = pcr.atmStrike > 0
      ? `${s.strikePrice > pcr.atmStrike ? "+" : ""}${((s.strikePrice - pcr.atmStrike) / pcr.atmStrike * 100).toFixed(1)}% from ATM`
      : "";
    lines.push(`| ${i + 1} | **₹${s.strikePrice.toLocaleString("en-IN")}** | ${s.oiLabel} | ${i === 0 ? "🟢 Strongest support" : i === 1 ? "🟩 Strong support" : "Support zone"} ${dist} |`);
  });

  lines.push(``);
  lines.push(`---`);
  lines.push(``);
  lines.push(`## 📅 Expiry Dates`);
  lines.push(pcr.expiryDates.slice(0, 5).map((d, i) => `- ${i === 0 ? "**" : ""}${d}${i === 0 ? " ← nearest (weekly)**" : i === 1 ? " ← next weekly" : ""}`).join("\n"));
  lines.push(``);
  lines.push(`## How to Use This Data`);
  lines.push(`| Scenario | Action |`);
  lines.push(`|---|---|`);
  lines.push(`| Nifty approaching strong **call OI strike** | Expect resistance — consider taking profits or reducing positions |`);
  lines.push(`| Nifty near strong **put OI strike** | Expect support — dip near this level may be an entry opportunity |`);
  lines.push(`| Nifty between support and resistance | Safe zone — directional move likely when it breaks either level |`);
  lines.push(`| **Max Pain** significantly above/below current price | On expiry Thursday, expect drift toward Max Pain |`);
  lines.push(`| PCR > 1.2 (BULLISH) | Market is over-hedged — as hedges unwind, rally tends to follow |`);
  lines.push(`| PCR < 0.8 (BEARISH) | Too many call buyers — complacency signal; sharp reversal risk |`);
  lines.push(``);
  lines.push(`---`);
  lines.push(`> ⚠️ **${DISCLAIMER}**`);

  return {
    markdown: lines.join("\n"),
    data: pcr,
  };
}
