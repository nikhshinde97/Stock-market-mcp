/**
 * News Candidate Extractor
 *
 * Extracts likely NSE stock symbols from free-text news headlines/snippets.
 * Used to drive the "news-first discovery" flow — instead of scoring a fixed
 * set of stocks and then fetching news, this module reads headlines first and
 * identifies which stocks are mentioned in the news today.
 *
 * Matching priority (highest to lowest):
 *   1. Exact NSE symbol match in text  (e.g. "RELIANCE surges...")
 *   2. Company name match              (e.g. "Tata Motors reports...")
 *   3. Alias/short-name match          (e.g. "Airtel announces...")
 *
 * False-positive guard: a block-list of generic market terms is always skipped
 * so common words like "India", "Nifty", "BSE", "RBI" never become matches.
 */

import type { StockMeta } from "../types/stock.js";
import { sanitiseExternalText } from "./validators.js";

export interface NewsItem {
  /** Headline text */
  title: string;
  /** Optional snippet / description */
  body?: string;
  /** Source URL */
  url?: string;
}

export interface ExtractedCandidate {
  symbol: string;
  companyName: string;
  /** Which text triggered the match */
  matchedTerm: string;
  /** How the match was made */
  matchType: "SYMBOL" | "COMPANY_NAME" | "ALIAS";
  /** Confidence 0–1 */
  confidence: number;
  /** The news items that mention this stock */
  sourceItems: NewsItem[];
}

/** Generic market terms that must never be treated as stock matches */
const BLOCK_LIST = new Set([
  "india", "indian", "nifty", "sensex", "nse", "bse", "rbi", "sebi",
  "market", "markets", "stock", "stocks", "share", "shares", "equity",
  "bank", "banks", "pharma", "auto", "it", "fmcg", "ipo", "global",
  "rupee", "dollar", "crude", "gold", "silver", "economy", "gdp",
  "inflation", "rate", "rates", "budget", "fiscal", "government",
  "minister", "ministry", "finance", "tax", "gst", "import", "export",
  "trade", "earnings", "results", "quarter", "q1", "q2", "q3", "q4",
  "fy", "revenue", "profit", "loss", "dividend", "bonus", "split",
  "rally", "fall", "crash", "surge", "tumble", "gains", "rise",
  "sensex", "midcap", "smallcap", "largecap", "index", "indices",
]);

/** Minimum alias/name length to avoid spurious short-word matches */
const MIN_ALIAS_LENGTH = 4;

function normalise(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9&\s]/g, " ").replace(/\s+/g, " ").trim();
}

function buildTextFromItem(item: NewsItem): string {
  return sanitiseExternalText(
    [item.title, item.body ?? ""].join(" "),
    800
  );
}

/**
 * Extract stock candidates mentioned in the given news items.
 *
 * @param newsItems - Array of news items (title + optional body)
 * @param universe  - Array of StockMeta to match against
 * @returns Deduplicated candidates sorted by confidence desc
 */
export function extractStockCandidatesFromNews(
  newsItems: NewsItem[],
  universe: StockMeta[]
): ExtractedCandidate[] {
  // Map symbol → candidate (accumulate source items)
  const candidateMap = new Map<string, ExtractedCandidate>();

  for (const item of newsItems) {
    const rawText = buildTextFromItem(item);
    const normText = normalise(rawText);
    const words = new Set(normText.split(" ").filter((w) => w.length >= MIN_ALIAS_LENGTH));

    for (const stock of universe) {
      // Already matched with maximum confidence → skip
      const existing = candidateMap.get(stock.symbol);
      if (existing?.confidence === 1.0) {
        existing.sourceItems.push(item);
        continue;
      }

      let matched = false;
      let matchTerm = "";
      let matchType: ExtractedCandidate["matchType"] = "ALIAS";
      let confidence = 0;

      // 1. NSE symbol exact match (highest confidence)
      const symLower = stock.nseSymbol.toLowerCase();
      if (
        !BLOCK_LIST.has(symLower) &&
        symLower.length >= MIN_ALIAS_LENGTH &&
        (normText.includes(" " + symLower + " ") ||
          normText.startsWith(symLower + " ") ||
          normText.endsWith(" " + symLower))
      ) {
        matched = true;
        matchTerm = stock.nseSymbol;
        matchType = "SYMBOL";
        confidence = 0.95;
      }

      // 2. Company name match
      if (!matched) {
        const compNorm = normalise(stock.companyName);
        if (
          compNorm.length >= MIN_ALIAS_LENGTH &&
          !BLOCK_LIST.has(compNorm) &&
          normText.includes(compNorm)
        ) {
          matched = true;
          matchTerm = stock.companyName;
          matchType = "COMPANY_NAME";
          confidence = 0.85;
        }
      }

      // 3. Alias match (iterate, pick highest confidence)
      if (!matched && stock.aliases && stock.aliases.length > 0) {
        for (const alias of stock.aliases) {
          if (alias.length < MIN_ALIAS_LENGTH) continue;
          const aliasNorm = normalise(alias);
          if (BLOCK_LIST.has(aliasNorm)) continue;
          // Multi-word aliases: substring match; single words: whole-word match
          const isMultiWord = aliasNorm.includes(" ");
          const aliasFound = isMultiWord
            ? normText.includes(aliasNorm)
            : words.has(aliasNorm);
          if (aliasFound) {
            matched = true;
            matchTerm = alias;
            matchType = "ALIAS";
            // Longer aliases → higher confidence (less likely to be coincidence)
            confidence = Math.min(0.8, 0.5 + aliasNorm.length * 0.03);
            break;
          }
        }
      }

      if (!matched) continue;

      if (existing) {
        // Update if this item gives higher confidence
        if (confidence > existing.confidence) {
          existing.matchedTerm = matchTerm;
          existing.matchType = matchType;
          existing.confidence = confidence;
        }
        existing.sourceItems.push(item);
      } else {
        candidateMap.set(stock.symbol, {
          symbol: stock.symbol,
          companyName: stock.companyName,
          matchedTerm: matchTerm,
          matchType,
          confidence,
          sourceItems: [item],
        });
      }
    }
  }

  // Sort by: confidence desc, then number of source items desc (more mentions = more relevant)
  return Array.from(candidateMap.values()).sort((a, b) => {
    const confDiff = b.confidence - a.confidence;
    if (Math.abs(confDiff) > 0.01) return confDiff;
    return b.sourceItems.length - a.sourceItems.length;
  });
}

/**
 * Deduplicate: if the same symbol appears multiple times in a list, keep one.
 */
export function deduplicateCandidates(
  candidates: ExtractedCandidate[]
): ExtractedCandidate[] {
  const seen = new Set<string>();
  return candidates.filter((c) => {
    if (seen.has(c.symbol)) return false;
    seen.add(c.symbol);
    return true;
  });
}
