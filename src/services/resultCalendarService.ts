/**
 * Result Calendar Service
 *
 * Detects whether a stock has quarterly / annual results scheduled
 * today or tomorrow using Yahoo Finance's calendarEvents module.
 *
 * Why this matters:
 *   Results days are binary events — a miss or beat can gap the stock
 *   5-15% overnight. Holding a delivery position into results without
 *   knowing is a significant undisclosed risk. Every stock with results
 *   scheduled within the next 2 calendar days gets a HIGH red flag.
 *
 * Cache: Results dates don't change intraday.
 *   → Cached per symbol with a 6-hour TTL (in-memory Map with expiry).
 *   → On failure returns { today: false, tomorrow: false } so analysis
 *     continues without blocking.
 */

import YahooFinanceLib from "yahoo-finance2";
import { logger, logError } from "../utils/logger.js";

// Must instantiate — calling static methods directly throws
// "Call `const yahooFinance = new YahooFinance()` first"
// suppressNotices goes in the constructor, not in quoteSummary options
const yahooFinance = new YahooFinanceLib({
  suppressNotices: ["yahooSurvey"],
} as ConstructorParameters<typeof YahooFinanceLib>[0]);

export interface ResultWindow {
  /** True if earnings/results are announced today (IST). */
  today: boolean;
  /** True if earnings/results are announced tomorrow (IST). */
  tomorrow: boolean;
  /** ISO date strings of all upcoming earnings dates found. */
  earningsDates: string[];
}

interface CacheEntry {
  data: ResultWindow;
  expiresAt: number; // Date.now() ms
}

/** 6 hours in milliseconds */
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

function toISTDateString(d: Date): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function todayIST(): string {
  return toISTDateString(new Date());
}

function tomorrowIST(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return toISTDateString(d);
}

class ResultCalendarService {
  private readonly cache = new Map<string, CacheEntry>();

  /**
   * Returns whether the given symbol has results scheduled today or tomorrow.
   * Symbol should include the exchange suffix (e.g. "SAIL.NS").
   * Returns { today: false, tomorrow: false } on failure.
   */
  async getResultWindow(symbol: string): Promise<ResultWindow> {
    // Check in-memory cache
    const now = Date.now();
    const cached = this.cache.get(symbol);
    if (cached && cached.expiresAt > now) return cached.data;

    try {
      // suppressNotices suppresses Yahoo Finance module deprecation warnings
      // suppressNotices is not valid in this version — omit it to avoid schema validation error
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const summary: any = await yahooFinance.quoteSummary(symbol, {
        modules: ["calendarEvents"],
      } as Parameters<typeof yahooFinance.quoteSummary>[1]);

      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      const rawDates: unknown = summary?.calendarEvents?.earnings?.earningsDate;
      const earningsDatesRaw: Date[] = Array.isArray(rawDates) ? (rawDates as Date[]) : [];

      const today = todayIST();
      const tomorrow = tomorrowIST();

      const earningsDates = earningsDatesRaw
        .map((d) => {
          try {
            return toISTDateString(d instanceof Date ? d : new Date(String(d)));
          } catch {
            return "";
          }
        })
        .filter(Boolean);

      const window: ResultWindow = {
        today: earningsDates.includes(today),
        tomorrow: earningsDates.includes(tomorrow),
        earningsDates,
      };

      this.cache.set(symbol, { data: window, expiresAt: now + CACHE_TTL_MS });

      if (window.today || window.tomorrow) {
        logger.info("results_event_detected", {
          symbol,
          today: window.today,
          tomorrow: window.tomorrow,
          dates: earningsDates,
        });
      }

      return window;
    } catch (err) {
      logError(`ResultCalendarService.getResultWindow(${symbol})`, err);
      // Fail-open: don't block analysis on a calendar fetch failure.
      const fallback: ResultWindow = { today: false, tomorrow: false, earningsDates: [] };
      // Cache the failure briefly (5 min) to avoid hammering Yahoo Finance
      this.cache.set(symbol, { data: fallback, expiresAt: now + 5 * 60 * 1000 });
      return fallback;
    }
  }
}

export const resultCalendarService = new ResultCalendarService();
