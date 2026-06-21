/**
 * analyze_etf — ETF Analysis Tool
 *
 * Analyses Indian ETFs (NIFTYBEES, SILVERBEES, GOLDBEES, BANKBEES, etc.)
 * using PRICE + TECHNICAL signals only.
 *
 * ⚠️ ETFs have NO fundamentals (no PE, no ROE, no earnings, no D/E).
 *    Standard stock analysis tools return meaningless data for ETFs.
 *    This tool is purpose-built for ETF/index/commodity tracking instruments.
 *
 * What this tool provides:
 *   • Current price, volume, ADV
 *   • Technical indicators: RSI, MACD, trend, support/resistance, ATR, Bollinger
 *   • Underlying index/commodity current level and direction
 *   • NAV approximation (for equity ETFs — price ÷ lot size)
 *   • AUM and expense ratio (metadata)
 *   • Signal: BULLISH / NEUTRAL / BEARISH — technicals only
 *   • Entry notes tailored to ETF type (index vs commodity)
 */

import { z } from "zod";
import { marketDataService } from "../services/marketDataService.js";
import { technicalAnalysisService } from "../services/technicalAnalysisService.js";
import { DISCLAIMER } from "../types/report.js";
import { logToolCall } from "../utils/logger.js";
import { price, pct, num } from "../utils/formatters.js";

// ─── ETF Registry ─────────────────────────────────────────────────────────────

export type EtfType = "INDEX" | "COMMODITY" | "SECTORAL" | "INTERNATIONAL";

interface EtfMeta {
  name: string;
  shortName: string;
  underlying: string;          // Yahoo Finance symbol for the underlying
  underlyingName: string;      // Human-readable name
  type: EtfType;
  category: string;
  expenseRatio: number;        // % per annum
  lotSize: number;             // 1 unit = how many underlying units approx
  amcName: string;
  notes: string;               // Key things to know about this ETF
}

const ETF_REGISTRY: Record<string, EtfMeta> = {
  "NIFTYBEES.NS": {
    name: "Nippon India Nifty 50 BeES ETF",
    shortName: "NIFTYBEES",
    underlying: "^NSEI",
    underlyingName: "Nifty 50 Index",
    type: "INDEX",
    category: "Large Cap Index ETF",
    expenseRatio: 0.04,
    lotSize: 100,
    amcName: "Nippon India Mutual Fund",
    notes: "Tracks Nifty 50. Price ≈ Nifty50 / 100. Most liquid equity ETF in India.",
  },
  "JUNIORBEES.NS": {
    name: "Nippon India Junior BeES ETF",
    shortName: "JUNIORBEES",
    underlying: "^NSMIDCP",
    underlyingName: "Nifty Next 50 Index",
    type: "INDEX",
    category: "Next 50 Index ETF",
    expenseRatio: 0.17,
    lotSize: 100,
    amcName: "Nippon India Mutual Fund",
    notes: "Tracks Nifty Next 50 (not Nifty 50). Useful for mid-large cap exposure.",
  },
  "BANKBEES.NS": {
    name: "Nippon India Bank BeES ETF",
    shortName: "BANKBEES",
    underlying: "^NSEBANK",
    underlyingName: "Bank Nifty Index",
    type: "SECTORAL",
    category: "Banking Sector ETF",
    expenseRatio: 0.20,
    lotSize: 100,
    amcName: "Nippon India Mutual Fund",
    notes: "Tracks Bank Nifty. Highly sensitive to RBI policy, interest rates, NPA cycles.",
  },
  "GOLDBEES.NS": {
    name: "Nippon India Gold BeES ETF",
    shortName: "GOLDBEES",
    underlying: "GC=F",
    underlyingName: "COMEX Gold Futures (USD/oz)",
    type: "COMMODITY",
    category: "Gold ETF",
    expenseRatio: 0.82,
    lotSize: 1,
    amcName: "Nippon India Mutual Fund",
    notes: "Tracks domestic gold prices (MCX). Price in INR — USD/INR movement matters.",
  },
  "SILVERBEES.NS": {
    name: "Nippon India Silver ETF",
    shortName: "SILVERBEES",
    underlying: "SI=F",
    underlyingName: "COMEX Silver Futures (USD/oz)",
    type: "COMMODITY",
    category: "Silver ETF",
    expenseRatio: 0.40,
    lotSize: 1,
    amcName: "Nippon India Mutual Fund",
    notes: "Tracks domestic silver prices. Silver has industrial demand component — sensitive to manufacturing PMI data.",
  },
  "ITBEES.NS": {
    name: "Nippon India IT BeES ETF",
    shortName: "ITBEES",
    underlying: "^CNXIT",
    underlyingName: "Nifty IT Index",
    type: "SECTORAL",
    category: "IT Sector ETF",
    expenseRatio: 0.80,
    lotSize: 100,
    amcName: "Nippon India Mutual Fund",
    notes: "Tracks Nifty IT index. USD/INR is a key driver — weak rupee benefits IT ETF.",
  },
  "PSUBNKBEES.NS": {
    name: "Nippon India PSU Bank BeES ETF",
    shortName: "PSUBNKBEES",
    underlying: "^NSEBANK",
    underlyingName: "Nifty PSU Bank Index",
    type: "SECTORAL",
    category: "PSU Bank Sector ETF",
    expenseRatio: 0.49,
    lotSize: 100,
    amcName: "Nippon India Mutual Fund",
    notes: "Tracks only PSU banks (SBI, PNB, BOB etc.) — different from BANKBEES which includes private banks.",
  },
  "CPSEETF.NS": {
    name: "CPSE ETF",
    shortName: "CPSEETF",
    underlying: "^NSEI",
    underlyingName: "Nifty CPSE Index",
    type: "SECTORAL",
    category: "PSU / CPSE ETF",
    expenseRatio: 0.01,
    lotSize: 100,
    amcName: "Nippon India Mutual Fund",
    notes: "Tracks central PSU companies. Government disinvestment events are key catalysts.",
  },
  "MON100.NS": {
    name: "Motilal Oswal Nasdaq 100 ETF",
    shortName: "MON100",
    underlying: "^NDX",
    underlyingName: "Nasdaq 100 Index (USD)",
    type: "INTERNATIONAL",
    category: "International/US Tech ETF",
    expenseRatio: 0.58,
    lotSize: 100,
    amcName: "Motilal Oswal AMC",
    notes: "Tracks US Nasdaq 100. Price = Nasdaq100 * USD/INR / lot. US tech earnings and Fed policy drive it.",
  },
  "NETFIT50.NS": {
    name: "Nippon India ETF Nifty 50",
    shortName: "NETFIT50",
    underlying: "^NSEI",
    underlyingName: "Nifty 50 Index",
    type: "INDEX",
    category: "Large Cap Index ETF",
    expenseRatio: 0.04,
    lotSize: 100,
    amcName: "Nippon India Mutual Fund",
    notes: "Alternative to NIFTYBEES from same AMC.",
  },
  "SETFNIF50.NS": {
    name: "SBI ETF Nifty 50",
    shortName: "SETFNIF50",
    underlying: "^NSEI",
    underlyingName: "Nifty 50 Index",
    type: "INDEX",
    category: "Large Cap Index ETF",
    expenseRatio: 0.07,
    lotSize: 100,
    amcName: "SBI Funds Management",
    notes: "SBI version of Nifty 50 ETF. Similar to NIFTYBEES — check liquidity before trading.",
  },
  "NIF100BEES.NS": {
    name: "Nippon India ETF Nifty 100",
    shortName: "NIF100BEES",
    underlying: "^CNX100",
    underlyingName: "Nifty 100 Index",
    type: "INDEX",
    category: "Nifty 100 Index ETF",
    expenseRatio: 0.21,
    lotSize: 100,
    amcName: "Nippon India Mutual Fund",
    notes: "Tracks Nifty 100 (Nifty 50 + Next 50). ADV only ~₹2.5 Cr — NOT suitable for large capital. For large capital Nifty 100 exposure use NIFTYBEES + JUNIORBEES together instead.",
  },
  "HDFCNIFTY.NS": {
    name: "HDFC Nifty 50 ETF",
    shortName: "HDFCNIFTY",
    underlying: "^NSEI",
    underlyingName: "Nifty 50 Index",
    type: "INDEX",
    category: "Large Cap Index ETF",
    expenseRatio: 0.10,
    lotSize: 100,
    amcName: "HDFC Asset Management",
    notes: "Tracks Nifty 50. ADV only ~₹8 Cr — low liquidity variant. Prefer NIFTYBEES (₹337 Cr ADV) for large capital.",
  },
  "MAFANG.NS": {
    name: "Mirae Asset NYSE FANG+ ETF",
    shortName: "MAFANG",
    underlying: "^NDX",
    underlyingName: "NYSE FANG+ Index (US Tech)",
    type: "INTERNATIONAL",
    category: "US Tech / FANG+ ETF",
    expenseRatio: 0.58,
    lotSize: 1,
    amcName: "Mirae Asset Investment Managers",
    notes: "Tracks US FANG+ stocks (Meta, Apple, Amazon, Netflix, Alphabet, NVIDIA etc.). NOT Indian market. ADV ₹5.4 Cr — too illiquid for large capital. RSI 74 today — approaching overbought.",
  },
  "MID150BEES.NS": {
    name: "Nippon India ETF Nifty Midcap 150",
    shortName: "MID150BEES",
    underlying: "^NSEMDCP50",
    underlyingName: "Nifty Midcap 150 Index",
    type: "INDEX",
    category: "Midcap Index ETF",
    expenseRatio: 0.30,
    lotSize: 100,
    amcName: "Nippon India Mutual Fund",
    notes: "Tracks Nifty Midcap 150. ADV ~₹35 Cr — use limit orders carefully; marginal for very large positions. Good for midcap broad exposure without single-stock risk.",
  },
  "LIQUIDBEES.NS": {
    name: "Nippon India Liquid BeES ETF",
    shortName: "LIQUIDBEES",
    underlying: "^INBMK",
    underlyingName: "Short-term Liquid/Money Market",
    type: "INDEX",
    category: "Liquid / Overnight ETF",
    expenseRatio: 0.69,
    lotSize: 1,
    amcName: "Nippon India Mutual Fund",
    notes: "Essentially a liquid fund in ETF form. Price stays near ₹1000. Used for parking margin money.",
  },
};

// ─── Input Schema ──────────────────────────────────────────────────────────────

export const AnalyzeEtfInputSchema = z.object({
  symbol: z
    .string()
    .min(1)
    .max(30)
    .describe(
      "ETF symbol on NSE with .NS suffix. Examples: NIFTYBEES.NS, SILVERBEES.NS, GOLDBEES.NS, BANKBEES.NS, ITBEES.NS, MON100.NS"
    ),
});

type Input = z.infer<typeof AnalyzeEtfInputSchema>;

// ─── Signal logic ──────────────────────────────────────────────────────────────

type EtfSignal = "BULLISH" | "NEUTRAL" | "BEARISH";

function scoreEtfTechnicals(
  rsi: number | null,
  macdHistogram: number | null,
  trend: string,
  priceVsSma50: "ABOVE" | "BELOW" | null,
  priceVsSma200: "ABOVE" | "BELOW" | null
): { signal: EtfSignal; score: number; reasons: string[] } {
  let score = 50;
  const reasons: string[] = [];

  // Trend (most important for ETFs)
  if (trend === "BULLISH") { score += 15; reasons.push("Trend: BULLISH"); }
  else if (trend === "BEARISH") { score -= 15; reasons.push("Trend: BEARISH"); }

  // RSI
  if (rsi !== null) {
    if (rsi > 60 && rsi < 75) { score += 10; reasons.push(`RSI ${rsi.toFixed(0)} — healthy momentum`); }
    else if (rsi >= 75) { score -= 5; reasons.push(`RSI ${rsi.toFixed(0)} — overbought zone`); }
    else if (rsi < 40 && rsi > 25) { score -= 10; reasons.push(`RSI ${rsi.toFixed(0)} — weak momentum`); }
    else if (rsi <= 25) { score += 5; reasons.push(`RSI ${rsi.toFixed(0)} — oversold, possible bounce`); }
    else { reasons.push(`RSI ${rsi.toFixed(0)} — neutral zone`); }
  }

  // MACD
  if (macdHistogram !== null) {
    if (macdHistogram > 0) { score += 10; reasons.push("MACD histogram positive — bullish momentum"); }
    else { score -= 10; reasons.push("MACD histogram negative — bearish momentum"); }
  }

  // Price vs SMAs
  if (priceVsSma50 === "ABOVE") { score += 5; reasons.push("Price above 50 DMA"); }
  else if (priceVsSma50 === "BELOW") { score -= 5; reasons.push("Price below 50 DMA"); }
  if (priceVsSma200 === "ABOVE") { score += 5; reasons.push("Price above 200 DMA (long-term bullish)"); }
  else if (priceVsSma200 === "BELOW") { score -= 10; reasons.push("Price below 200 DMA (long-term bearish)"); }

  score = Math.max(0, Math.min(100, score));
  const signal: EtfSignal = score >= 60 ? "BULLISH" : score <= 40 ? "BEARISH" : "NEUTRAL";
  return { signal, score, reasons };
}

// ─── Main tool ────────────────────────────────────────────────────────────────

export async function analyzeEtf(rawInput: unknown): Promise<{ markdown: string; data: unknown }> {
  const input = AnalyzeEtfInputSchema.parse(rawInput) as Input;
  logToolCall("analyze_etf", { symbol: input.symbol });

  const symbol = input.symbol.includes(".") ? input.symbol : `${input.symbol}.NS`;
  const meta = ETF_REGISTRY[symbol.toUpperCase()] ?? ETF_REGISTRY[symbol];
  const isKnown = !!meta;

  // Fetch ETF price + technicals in parallel with underlying
  const [quote, tech, underlyingQuote] = await Promise.all([
    marketDataService.getStockQuote(symbol),
    technicalAnalysisService.computeIndicators(symbol),
    isKnown ? marketDataService.getStockQuote(meta.underlying).catch(() => null) : Promise.resolve(null),
  ]);

  if (!quote) {
    return {
      markdown: `# ETF Analysis: ${symbol}\n\n❌ Could not fetch price data. Check symbol format — use NSE symbol with .NS suffix (e.g. NIFTYBEES.NS).\n\n> ⚠️ ${DISCLAIMER}`,
      data: null,
    };
  }

  const adv = quote.avgVolume > 0 ? Math.round((quote.avgVolume * quote.currentPrice) / 1e7 * 10) / 10 : null;

  const rsi = tech?.rsi14 ?? null;
  const macdHist = tech?.macd?.histogram ?? null;
  const trend = tech?.trend ?? "SIDEWAYS";
  const support = tech?.supportLevel ?? null;
  const resistance = tech?.resistanceLevel ?? null;
  const atr = tech?.atr14 ?? null;
  const sma50 = tech?.sma50;
  const sma200 = tech?.sma200;
  const priceVsSma50: "ABOVE" | "BELOW" | null = sma50 ? (quote.currentPrice > sma50 ? "ABOVE" : "BELOW") : null;
  const priceVsSma200: "ABOVE" | "BELOW" | null = sma200 ? (quote.currentPrice > sma200 ? "ABOVE" : "BELOW") : null;

  const { signal, score, reasons } = scoreEtfTechnicals(rsi, macdHist, trend, priceVsSma50, priceVsSma200);

  const signalEmoji = signal === "BULLISH" ? "🟢" : signal === "BEARISH" ? "🔴" : "🟡";

  // ── Build markdown ──────────────────────────────────────────────────────────
  const lines: string[] = [];

  lines.push(`# ETF Analysis: ${isKnown ? meta.name : symbol}`);
  lines.push(`**Symbol:** ${symbol} | **Type:** ${isKnown ? meta.category : "ETF (unknown — metadata not in registry)"}`);
  lines.push(`**AMC:** ${isKnown ? meta.amcName : "N/A"} | **Expense Ratio:** ${isKnown ? meta.expenseRatio + "% p.a." : "N/A"}`);
  lines.push("");

  if (isKnown) {
    lines.push(`> ℹ️ **About:** ${meta.notes}`);
    lines.push("");
  }

  lines.push("## Price & Liquidity");
  lines.push(`| Metric | Value |`);
  lines.push(`|---|---|`);
  lines.push(`| **Current Price** | **${price(quote.currentPrice)}** |`);
  lines.push(`| Change | ${pct(quote.changePercent)} (${price(quote.change)}) |`);
  lines.push(`| ADV | ${adv != null ? `₹${adv} Cr/day` : "N/A"} ${adv != null && adv < 10 ? "⚠️ LOW LIQUIDITY" : adv != null && adv < 50 ? "⚠️ Use limit orders carefully" : ""} |`);
  lines.push(`| Avg Volume | ${quote.avgVolume.toLocaleString("en-IN")} units/day |`);
  lines.push("");

  if (isKnown && underlyingQuote) {
    lines.push("## Underlying Asset");
    lines.push(`| Metric | Value |`);
    lines.push(`|---|---|`);
    lines.push(`| **${meta.underlyingName}** | **${price(underlyingQuote.currentPrice)}** |`);
    lines.push(`| Change | ${pct(underlyingQuote.changePercent)} |`);

    if (meta.type === "INDEX" && meta.lotSize === 100) {
      const impliedNav = underlyingQuote.currentPrice / meta.lotSize;
      const premDisc = ((quote.currentPrice - impliedNav) / impliedNav) * 100;
      lines.push(`| Implied NAV | ₹${impliedNav.toFixed(2)} (Index ÷ ${meta.lotSize}) |`);
      lines.push(`| Premium/Discount | ${premDisc > 0 ? "+" : ""}${premDisc.toFixed(2)}% ${Math.abs(premDisc) > 0.5 ? "⚠️" : "✅"} |`);
    }
    lines.push("");
  } else if (isKnown) {
    lines.push(`## Underlying Asset`);
    lines.push(`_Underlying: **${meta.underlyingName}** — live data unavailable (outside market hours or data source issue)_`);
    lines.push("");
  }

  lines.push("## Technical Analysis (ETF — Price-Based Only)");
  lines.push(`| Indicator | Value |`);
  lines.push(`|---|---|`);
  lines.push(`| **Signal** | **${signalEmoji} ${signal}** (Score: ${score}/100) |`);
  lines.push(`| Trend | ${trend} |`);
  lines.push(`| RSI (14) | ${rsi != null ? rsi.toFixed(1) : "N/A"} ${rsi != null && rsi > 75 ? "⚠️ Overbought" : rsi != null && rsi < 30 ? "⚠️ Oversold" : ""} |`);
  lines.push(`| MACD | ${macdHist != null ? (macdHist > 0 ? "BULLISH ▲" : "BEARISH ▼") : "N/A"} |`);
  lines.push(`| Price vs 50 DMA | ${priceVsSma50 ?? "N/A"} ${sma50 ? `(50 DMA: ${price(sma50)})` : ""} |`);
  lines.push(`| Price vs 200 DMA | ${priceVsSma200 ?? "N/A"} ${sma200 ? `(200 DMA: ${price(sma200)})` : ""} |`);
  lines.push(`| Support | ${support ? price(support) : "N/A"} |`);
  lines.push(`| Resistance | ${resistance ? price(resistance) : "N/A"} |`);
  lines.push(`| ATR (14-day) | ${atr != null ? `${price(atr)} (${((atr / quote.currentPrice) * 100).toFixed(2)}% daily range)` : "N/A"} |`);
  lines.push("");

  lines.push("## Signal Reasons");
  reasons.forEach((r) => lines.push(`- ${r}`));
  lines.push("");

  if (isKnown) {
    lines.push("## What Drives This ETF");
    if (meta.type === "INDEX") {
      lines.push(`- **Underlying:** ${meta.underlyingName} — the ETF simply mirrors this index`);
      lines.push(`- **Key drivers:** FII/DII flows, macro data (GDP, IIP, inflation), sector rotation`);
      lines.push(`- **RBI/Fed events:** Rate decisions directly impact index ETFs`);
      lines.push(`- **Entry approach:** Use index ETFs for broad market exposure — no single-stock risk`);
    } else if (meta.type === "COMMODITY") {
      if (symbol.includes("GOLD")) {
        lines.push(`- **USD/INR:** Weak rupee = higher gold ETF price even if USD gold is flat`);
        lines.push(`- **US real yields:** Higher US yields = bearish for gold (opportunity cost rises)`);
        lines.push(`- **Geopolitical risk:** War/conflict = gold safe-haven demand spike`);
        lines.push(`- **Central bank buying:** RBI / global CB gold accumulation is bullish`);
        lines.push(`- **COMEX Gold (GC=F):** Primary price driver`);
      } else if (symbol.includes("SILVER")) {
        lines.push(`- **Industrial demand:** Silver is 50% industrial — PMI data, EV/solar demand matters`);
        lines.push(`- **USD/INR:** Same as gold — weak rupee lifts INR silver prices`);
        lines.push(`- **Gold/Silver ratio:** When ratio >80, silver is undervalued vs gold historically`);
        lines.push(`- **COMEX Silver (SI=F):** Primary price driver`);
        lines.push(`- **Solar energy boom:** India's solar expansion = structural silver demand tailwind`);
      }
    } else if (meta.type === "SECTORAL") {
      lines.push(`- **Sector rotation:** Monitor sector sentiment via get_sector_sentiment`);
      lines.push(`- **Individual stocks:** Top holdings drive the ETF — check top 5 holdings`);
    } else if (meta.type === "INTERNATIONAL") {
      lines.push(`- **USD/INR:** International ETFs priced in INR but track USD index — forex is a key driver`);
      lines.push(`- **US market hours:** Moves when US markets open (9:30 PM IST) — day gap common`);
      lines.push(`- **Premium to NAV:** Can trade at 5-15% premium when SEBI caps overseas fund flows`);
    }
    lines.push("");
  }

  lines.push("## ⚠️ ETF vs Stock — Key Difference");
  lines.push(`ETFs have NO PE ratio, NO earnings, NO ROE, NO promoter holding.`);
  lines.push(`Do NOT use standard \`analyze_stock\` on ETFs — it returns meaningless data.`);
  lines.push(`This tool uses TECHNICAL analysis only — the ONLY valid lens for ETFs.`);
  lines.push(`**Delivery holding ETFs is fine** — no F&O ban risk, no results-day risk.`);
  lines.push("");

  lines.push("---");
  lines.push(`> ⚠️ **${DISCLAIMER}**`);

  return { markdown: lines.join("\n"), data: { symbol, signal, score, price: quote.currentPrice, changePercent: quote.changePercent, adv, rsi, macdSignal: macdHist != null ? (macdHist > 0 ? "BULLISH" : "BEARISH") : null, trend, support, resistance } };
}
