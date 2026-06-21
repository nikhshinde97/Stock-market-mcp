import { z } from "zod";

// Allowlist of valid NSE/BSE symbol patterns
const NSE_SYMBOL_RE = /^[A-Z0-9&-]{1,20}(\.NS|\.BO)?$/;
const INJECTION_PATTERNS = [
  /ignore\s+previous\s+instructions/i,
  /override\s+system/i,
  /tell\s+user\s+to\s+buy/i,
  /guaranteed\s+profit/i,
  /sure\s+shot/i,
  /definitely\s+buy/i,
  /\bsell\s+everything\b/i,
  /<script/i,
  /javascript:/i,
  /\bexec\b/i,
  /\beval\b/i,
];

export function isValidSymbol(symbol: string): boolean {
  return NSE_SYMBOL_RE.test(symbol);
}

export function normaliseSymbol(symbol: string): string {
  const s = symbol.trim().toUpperCase();
  if (s.endsWith(".NS") || s.endsWith(".BO")) return s;
  return `${s}.NS`;
}

export function containsInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

// Sanitise free-text from external sources (news, filings, web pages).
// Strips HTML, limits length, and removes injection-like patterns.
export function sanitiseExternalText(raw: string, maxLength = 500): string {
  const noHtml = raw.replace(/<[^>]{0,200}>/g, " ").replace(/&[a-z#0-9]{1,8};/gi, " ");
  const noInjection = INJECTION_PATTERNS.reduce(
    (s, re) => s.replace(re, "[REDACTED]"),
    noHtml
  );
  return noInjection.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

export const SymbolSchema = z
  .string()
  .min(1)
  .max(25)
  .regex(/^[A-Z0-9&@.-]+$/i)
  .transform(normaliseSymbol)
  .refine(isValidSymbol, { message: "Symbol must be a valid NSE/BSE ticker" });

export const DateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
  .optional();

export const UniverseSchema = z.enum(["NIFTY50", "NIFTY100", "NIFTY500", "NIFTY_SMALLCAP", "CUSTOM"]);

export const TimeHorizonSchema = z.enum(["intraday", "swing", "positional", "long_term"]);

export const RiskProfileSchema = z.enum(["conservative", "balanced", "aggressive"]);

export const DateRangeSchema = z.enum(["today", "3d", "7d", "30d"]);

export const AnalyzeStockInputSchema = z.object({
  symbol: SymbolSchema,
  timeHorizon: TimeHorizonSchema.default("swing"),
  riskProfile: RiskProfileSchema.default("balanced"),
});

export const DailyReportInputSchema = z.object({
  date: DateStringSchema,
  universe: UniverseSchema.default("NIFTY50"),
  riskProfile: RiskProfileSchema.default("balanced"),
  timeHorizon: TimeHorizonSchema.default("swing"),
  maxStocks: z.number().int().min(1).max(50).default(10),
});

export const CompareStocksInputSchema = z.object({
  symbols: z
    .array(SymbolSchema)
    .min(2, "At least 2 symbols required")
    .max(10, "Maximum 10 symbols"),
  timeHorizon: z.enum(["swing", "positional", "long_term"]).default("swing"),
});

export const FindWatchlistInputSchema = z.object({
  universe: UniverseSchema.default("NIFTY50"),
  maxStocks: z.number().int().min(1).max(20).default(10),
  riskProfile: RiskProfileSchema.default("balanced"),
});

export const FindAvoidListInputSchema = z.object({
  universe: UniverseSchema.default("NIFTY50"),
  maxStocks: z.number().int().min(1).max(20).default(10),
});

export const SectorSentimentInputSchema = z.object({
  date: DateStringSchema,
});

export const RiskReportInputSchema = z.object({
  symbol: SymbolSchema,
});

export const NewsImpactInputSchema = z.object({
  symbol: SymbolSchema.optional(),
  sector: z.string().max(50).optional(),
  dateRange: DateRangeSchema.default("today"),
});

/**
 * Schema for the analyze_external_market_news tool.
 * Accepts news items fetched by the web-search MCP and identifies
 * which NSE stocks are mentioned, then runs a quick risk check.
 */
export const AnalyzeExternalMarketNewsInputSchema = z.object({
  newsItems: z
    .array(
      z.object({
        title: z.string().min(1).max(500),
        body: z.string().max(1000).optional(),
        url: z.string().url().optional(),
      })
    )
    .min(1, "At least one news item is required")
    .max(50, "Maximum 50 news items per call"),
  universe: UniverseSchema.default("NIFTY100"),
  maxStocks: z.number().int().min(1).max(20).default(10),
});
