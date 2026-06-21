/**
 * Scan History Store
 *
 * Persists which symbols were shown in the watchlist/avoid-list each day.
 * Used by the rotation engine to reduce repetition — stocks that appeared
 * in the last N days get lower priority unless they have a fresh news catalyst.
 *
 * Storage: <projectRoot>/data/scan-history.json  (created on first use)
 * Format:
 * {
 *   "2026-05-10": {
 *     "watchlist": ["RELIANCE.NS", "TCS.NS", ...],
 *     "avoid": ["PAYTM.NS", ...],
 *     "timestamp": "2026-05-10T04:30:00.000Z"
 *   },
 *   ...
 * }
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { logger } from "./logger.js";
import { appConfig } from "../config.js";

// Resolve project root (two levels up from src/utils/)
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PROJECT_ROOT = join(__dirname, "..", "..");
const HISTORY_DIR = join(PROJECT_ROOT, "data");
const HISTORY_FILE = join(HISTORY_DIR, "scan-history.json");

// Max days to keep in history file (older entries are pruned on save)
const MAX_HISTORY_DAYS = 30;

interface DayEntry {
  watchlist: string[];
  avoid: string[];
  timestamp: string;
}

type HistoryStore = Record<string, DayEntry>;

function ensureDir(): void {
  if (!existsSync(HISTORY_DIR)) {
    mkdirSync(HISTORY_DIR, { recursive: true });
  }
}

function loadHistory(): HistoryStore {
  try {
    ensureDir();
    if (!existsSync(HISTORY_FILE)) return {};
    const raw = readFileSync(HISTORY_FILE, "utf-8");
    return JSON.parse(raw) as HistoryStore;
  } catch (err) {
    logger.warn("scan-history: failed to load, starting fresh", { err });
    return {};
  }
}

function saveHistory(store: HistoryStore): void {
  try {
    ensureDir();
    // Prune old entries
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - MAX_HISTORY_DAYS);
    const pruned: HistoryStore = {};
    for (const [date, entry] of Object.entries(store)) {
      if (new Date(date) >= cutoff) {
        pruned[date] = entry;
      }
    }
    writeFileSync(HISTORY_FILE, JSON.stringify(pruned, null, 2), "utf-8");
  } catch (err) {
    logger.warn("scan-history: failed to save", { err });
  }
}

/**
 * Check whether a symbol appeared in the watchlist or avoid list
 * within the last `days` calendar days.
 * Returns false immediately if scan history is disabled in config.
 */
export function wasShownRecently(symbol: string, days: number): boolean {
  if (!appConfig.enableScanHistory) return false;
  const store = loadHistory();
  const today = new Date();
  for (let i = 1; i <= days; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    const entry = store[key];
    if (!entry) continue;
    if (entry.watchlist.includes(symbol) || entry.avoid.includes(symbol)) {
      return true;
    }
  }
  return false;
}

/**
 * Filter a list of candidates to exclude recently shown symbols.
 *
 * @param candidates - Array of StockMeta-like objects with `symbol` field
 * @param days       - Lookback window in days (default 5)
 * @param forceIncludeSymbols - Symbols to include regardless (e.g. fresh news catalysts)
 * @param minResultCount - If filtering leaves fewer than this, include least-recent ones to meet minimum
 */
export function filterRecentlyShown<T extends { symbol: string }>(
  candidates: T[],
  days = 5,
  forceIncludeSymbols: Set<string> = new Set(),
  minResultCount = 5
): T[] {
  const fresh = candidates.filter(
    (c) => forceIncludeSymbols.has(c.symbol) || !wasShownRecently(c.symbol, days)
  );

  // If we got enough fresh ones, return them
  if (fresh.length >= minResultCount) return fresh;

  // Otherwise top up with recently-shown ones (least recently shown first)
  const store = loadHistory();
  const recentlyShown = candidates.filter(
    (c) => !forceIncludeSymbols.has(c.symbol) && wasShownRecently(c.symbol, days)
  );

  // Sort by how long ago they were last shown (oldest first = least recent = preferred)
  recentlyShown.sort((a, b) => {
    const lastA = lastShownDate(a.symbol, store);
    const lastB = lastShownDate(b.symbol, store);
    return lastA - lastB; // ascending: older = lower number = preferred
  });

  const needed = minResultCount - fresh.length;
  return [...fresh, ...recentlyShown.slice(0, needed)];
}

function lastShownDate(symbol: string, store: HistoryStore): number {
  const today = Date.now();
  for (const [dateStr, entry] of Object.entries(store)) {
    if (entry.watchlist.includes(symbol) || entry.avoid.includes(symbol)) {
      return new Date(dateStr).getTime();
    }
  }
  return today - 365 * 24 * 60 * 60 * 1000; // not found → treat as very old
}

/**
 * Save the results of today's scan to history.
 * Call this at the end of findTodayWatchlist / findStocksToAvoid.
 *
 * @param date - YYYY-MM-DD (defaults to today UTC)
 */
export function saveScanHistory(
  watchlistSymbols: string[],
  avoidSymbols: string[],
  date?: string
): void {
  const key = date ?? new Date().toISOString().slice(0, 10);
  const store = loadHistory();
  const existing = store[key] ?? { watchlist: [], avoid: [], timestamp: "" };

  // Merge with any existing entry for today (e.g. multiple runs)
  store[key] = {
    watchlist: Array.from(new Set([...existing.watchlist, ...watchlistSymbols])),
    avoid: Array.from(new Set([...existing.avoid, ...avoidSymbols])),
    timestamp: new Date().toISOString(),
  };
  saveHistory(store);
}
