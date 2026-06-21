/**
 * F&O Ban List Service
 *
 * NSE publishes a daily list of securities in the F&O ban period.
 * Stocks in ban period have position limits that prevent fresh entries —
 * this must be flagged as a HIGH red flag on every watchlist output.
 *
 * Data source: https://archives.nseindia.com/fo/fo_secban.csv
 * Format: CSV with header row; symbol in column 2 (index 1) on data rows.
 *         Example row: "1,SAIL,28-May-2024"
 *
 * Cache strategy: The list changes at most once per trading day.
 *   → Cached by IST date string; any new call on the same date returns
 *     the cached Set without a network request.
 *   → On fetch failure we return an empty Set (fail-open) so the rest of
 *     the analysis is not blocked.
 */

import https from "node:https";
import axios from "axios";
import { logger, logApiCall, logError } from "../utils/logger.js";

// NSE migrated their archives to a new domain in 2024.
// Try new domain first, fall back to old domain if 404.
const FNO_BAN_URLS = [
  "https://nsearchives.nseindia.com/fo/fo_secban.csv",
  "https://archives.nseindia.com/fo/fo_secban.csv",
];

const httpClient = axios.create({
  timeout: 10_000,
  httpsAgent: new https.Agent({ rejectUnauthorized: false }),
  headers: {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0",
    Accept: "text/plain, text/csv, */*",
    Referer: "https://www.nseindia.com/",
    "Accept-Language": "en-US,en;q=0.9",
  },
});

function todayIST(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * Header patterns — lines matching these are skipped when parsing CSV.
 */
const HEADER_RE = /^(sr\.?\s*no|serial|symbol|security|#|sl\.?\s*no)/i;

class FnoService {
  /** In-memory store: IST date string → Set of uppercase NSE symbols in ban */
  private readonly cache = new Map<string, Set<string>>();

  /**
   * Returns the current F&O ban Set.
   * Fetches from NSE on first call of the day; subsequent calls are O(1).
   * Returns an empty Set on fetch failure (fail-open).
   */
  async getBanList(): Promise<Set<string>> {
    const today = todayIST();
    const cached = this.cache.get(today);
    if (cached) return cached;

    try {
      // Try each URL in order — NSE migrated domains; fall back gracefully
      let csvText = "";
      let fetchedFrom = "";
      for (const url of FNO_BAN_URLS) {
        try {
          const start = Date.now();
          const resp = await httpClient.get<string>(url, { responseType: "text" });
          logApiCall("nse", "fo_secban.csv", Date.now() - start);
          csvText = resp.data;
          fetchedFrom = url;
          break; // success — stop trying
        } catch (urlErr) {
          logger.warn("fno_url_failed", { url, error: String(urlErr) });
          // try next URL
        }
      }
      if (!csvText) throw new Error("All F&O ban URLs failed");

      const banSet = new Set<string>();
      const lines = csvText.split(/\r?\n/);

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;

        // Skip header / label rows
        if (HEADER_RE.test(line)) continue;

        // Columns may be comma-separated: "1,SAIL,28-May-2024"
        // or may just be the symbol alone.
        const parts = line.split(",");
        let sym: string | undefined;

        if (parts.length >= 2) {
          // col 0 = serial number, col 1 = symbol
          const candidate = parts[1]?.trim().toUpperCase();
          if (candidate && /^[A-Z0-9&-]{1,20}$/.test(candidate)) {
            sym = candidate;
          }
        } else {
          // Single-column — the whole line is the symbol
          const candidate = parts[0]?.trim().toUpperCase();
          if (candidate && /^[A-Z0-9&-]{1,20}$/.test(candidate)) {
            sym = candidate;
          }
        }

        if (sym) banSet.add(sym);
      }

      // Keep only today in cache (stale dates evicted automatically)
      this.cache.clear();
      this.cache.set(today, banSet);
      logger.info("fno_ban_list_loaded", { count: banSet.size, date: today, source: fetchedFrom });
      return banSet;
    } catch (err) {
      logError("FnoService.getBanList", err);
      // Fail-open: return empty set so analysis continues unblocked.
      // The tool will not add a false "ban" flag, but also won't crash.
      return new Set<string>();
    }
  }

  /**
   * Check whether a single NSE symbol is currently in the F&O ban period.
   * Pass the plain NSE symbol without exchange suffix (e.g. "SAIL", not "SAIL.NS").
   */
  async isInFnoBan(nseSymbol: string): Promise<boolean> {
    const banList = await this.getBanList();
    return banList.has(nseSymbol.toUpperCase());
  }

  /** Expose ban list size (useful for logging / health checks). */
  async banCount(): Promise<number> {
    return (await this.getBanList()).size;
  }
}

export const fnoService = new FnoService();
