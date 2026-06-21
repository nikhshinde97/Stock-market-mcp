/**
 * Rotation Engine
 *
 * Produces a deterministic but daily-rotating stock basket so the watchlist
 * tool never scans the same first-N stocks every day.
 *
 * Algorithm:
 *   1. Combine nseSymbol + YYYY-MM-DD date string.
 *   2. Hash with a fast djb2-style function to get a numeric sort key.
 *   3. Sort the whole universe by that key.
 *   4. Apply sector diversity cap (max `sectorMaxPerBatch` per sector).
 *   5. Return the top `maxStocks` entries.
 *
 * Same date → same basket (deterministic).
 * Different dates → different ordering (rotation).
 */

import type { StockMeta, Sector } from "../types/stock.js";
import { appConfig } from "../config.js";

export interface RotationOptions {
  stocks: StockMeta[];
  /** YYYY-MM-DD — defaults to today if omitted */
  date?: string;
  /** How many stocks to return. Default 30 */
  maxStocks?: number;
  /** Max stocks from any single sector in one batch. Default 4 */
  sectorMaxPerBatch?: number;
}

/**
 * djb2-inspired 32-bit hash of a string.
 */
function djb2Hash(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  }
  return h;
}

/**
 * Mulberry32 — fast seeded PRNG.
 * Returns a function that yields a new float [0,1) on each call.
 */
function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 15), 1 | z);
    z ^= z + Math.imul(z ^ (z >>> 7), 61 | z);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

function todayIST(): string {
  // Returns YYYY-MM-DD in Asia/Kolkata timezone
  try {
    const now = new Date();
    const isoInKolkata = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
    return isoInKolkata; // already YYYY-MM-DD from en-CA locale
  } catch {
    // Fallback: UTC
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * Return a rotated, sector-diverse slice of `stocks` for the given date.
 *
 * Guarantees:
 * - Deterministic: same date + same input → same output.
 * - Rotation: different dates → different first-N stocks.
 * - Diversity: no sector contributes more than `sectorMaxPerBatch` stocks.
 */
export function getRotatedUniverse(opts: RotationOptions): StockMeta[] {
  const {
    stocks,
    date = todayIST(),
    maxStocks = appConfig.maxScanStocks,
    sectorMaxPerBatch = appConfig.sectorMaxPerBatch,
  } = opts;

  if (stocks.length === 0) return [];

  // Step 1: seed PRNG from the date string
  const dateSeed = djb2Hash(date);
  const rand = mulberry32(dateSeed);

  // Step 2: Assign each stock a random sort key from the seeded PRNG.
  // rand() is called once per stock in array order, so for the same date
  // the same stock always gets the same random key → deterministic.
  // Different dates → different PRNG sequence → different ordering.
  const keyed = stocks.map((s) => ({
    stock: s,
    key: rand(),
  }));

  // Step 3: sort by key ascending (deterministic shuffle per date)
  keyed.sort((a, b) => a.key - b.key);

  // Step 3: apply sector cap
  const sectorCount = new Map<Sector, number>();
  const result: StockMeta[] = [];

  for (const { stock } of keyed) {
    if (result.length >= maxStocks) break;
    const count = sectorCount.get(stock.sector) ?? 0;
    if (count >= sectorMaxPerBatch) continue;
    sectorCount.set(stock.sector, count + 1);
    result.push(stock);
  }

  // Edge case: if sector cap was too tight and we got fewer than maxStocks,
  // fill remaining slots ignoring sector cap (better to scan more than miss)
  if (result.length < maxStocks) {
    const resultSet = new Set(result.map((s) => s.symbol));
    for (const { stock } of keyed) {
      if (result.length >= maxStocks) break;
      if (!resultSet.has(stock.symbol)) {
        result.push(stock);
        resultSet.add(stock.symbol);
      }
    }
  }

  return result;
}

/**
 * Convenience: get a single deterministic number in [0, n) from a date string.
 * Useful for picking a random-but-repeatable starting offset.
 */
export function dailyOffset(date: string, n: number): number {
  if (n <= 0) return 0;
  const rand = mulberry32(djb2Hash(date));
  return Math.floor(rand() * n);
}
