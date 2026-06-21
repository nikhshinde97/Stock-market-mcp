/**
 * Option Chain Service — Nifty PCR + Max Pain
 *
 * Fetches the Nifty 50 option chain from NSE and computes:
 *   1. PCR (Put-Call Ratio) = Total Put OI / Total Call OI
 *   2. Max Pain = strike price where option writers lose the least money
 *   3. Nearest expiry date
 *
 * NSE requires a browser-like session cookie before serving the JSON API.
 * We mimic that by hitting the homepage first to seed the cookie jar,
 * then fetching the option chain.
 *
 * Cache: 20 minutes — option chain data doesn't need to be real-time for
 * pre-market delivery analysis. Re-fetched on first call after cache expires.
 *
 * Fail-open: On any failure, returns null so callers can display
 * "PCR unavailable" without blocking the rest of the analysis.
 */

import https from "node:https";
import axios, { type AxiosInstance } from "axios";
import { logger, logApiCall, logError } from "../utils/logger.js";

const NSE_HOME = "https://www.nseindia.com";
const NSE_OPTION_CHAIN_NIFTY = `${NSE_HOME}/api/option-chain-indices?symbol=NIFTY`;

/** Cache TTL in milliseconds (20 minutes) */
const CACHE_TTL_MS = 20 * 60 * 1000;

export interface StrikeOI {
  strikePrice: number;
  openInterest: number;
  oiLabel: string; // formatted like "12.5L"
}

export interface PcrSnapshot {
  /** Put-Call Ratio by open interest */
  pcr: number;
  /** Human-readable bias based on PCR value */
  bias: "BULLISH" | "NEUTRAL" | "BEARISH";
  /** One-line interpretation */
  interpretation: string;
  /** Nearest expiry date (DD-MMM-YYYY) */
  nearestExpiry: string;
  /** All available expiry dates */
  expiryDates: string[];
  /** Max Pain strike price (₹) */
  maxPain: number;
  /** Current Nifty ATM strike (approx) */
  atmStrike: number;
  /** Total Call OI (lots) */
  totalCallOI: number;
  /** Total Put OI (lots) */
  totalPutOI: number;
  /** Top 5 call OI strikes — these act as RESISTANCE levels */
  topCallStrikes: StrikeOI[];
  /** Top 5 put OI strikes — these act as SUPPORT levels */
  topPutStrikes: StrikeOI[];
  /** Timestamp when this snapshot was fetched */
  fetchedAt: string;
}

interface CacheEntry {
  data: PcrSnapshot;
  expiresAt: number;
}

/** Creates a fresh Axios client with browser-like headers and cookie jar support */
function createNseClient(): AxiosInstance {
  return axios.create({
    timeout: 15_000,
    httpsAgent: new https.Agent({ rejectUnauthorized: false }),
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      Accept: "application/json, text/html, */*",
      "Accept-Language": "en-US,en;q=0.9",
      "Accept-Encoding": "gzip, deflate, br",
      Connection: "keep-alive",
      Referer: NSE_HOME + "/",
      "sec-ch-ua": '"Chromium";v="124", "Google Chrome";v="124"',
      "sec-ch-ua-platform": '"Windows"',
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
    },
    withCredentials: true,
  });
}

/** Interpret PCR value into a trading bias */
function interpretPcr(pcr: number): { bias: PcrSnapshot["bias"]; interpretation: string } {
  if (pcr >= 1.3)
    return {
      bias: "BULLISH",
      interpretation: `PCR ${pcr.toFixed(2)} — market heavily hedged with puts; unwinding likely → bullish tilt`,
    };
  if (pcr >= 1.1)
    return {
      bias: "BULLISH",
      interpretation: `PCR ${pcr.toFixed(2)} — more puts than calls; mild bullish bias`,
    };
  if (pcr >= 0.9)
    return {
      bias: "NEUTRAL",
      interpretation: `PCR ${pcr.toFixed(2)} — balanced; no directional edge from option positioning`,
    };
  if (pcr >= 0.7)
    return {
      bias: "BEARISH",
      interpretation: `PCR ${pcr.toFixed(2)} — calls dominating; market overconfident → bearish tilt`,
    };
  return {
    bias: "BEARISH",
    interpretation: `PCR ${pcr.toFixed(2)} — very high call writing; strong bearish signal from option chain`,
  };
}

/** Calculate max pain: strike where total option writer loss is minimised */
function calcMaxPain(
  data: Array<{ strikePrice: number; ceOI: number; peOI: number }>
): number {
  if (data.length === 0) return 0;

  let minPain = Infinity;
  let maxPainStrike = data[0]!.strikePrice;

  for (const row of data) {
    const s = row.strikePrice;
    let pain = 0;

    for (const other of data) {
      const k = other.strikePrice;
      // Loss to call writers if market expires at s
      if (s > k) pain += (s - k) * other.ceOI;
      // Loss to put writers if market expires at s
      if (s < k) pain += (k - s) * other.peOI;
    }

    if (pain < minPain) {
      minPain = pain;
      maxPainStrike = s;
    }
  }
  return maxPainStrike;
}

function todayISTStr(): string {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date());
  } catch {
    return new Date().toISOString();
  }
}

class OptionChainService {
  private cache: CacheEntry | null = null;

  /** Fetch Nifty PCR + Max Pain. Returns null on failure (fail-open). */
  async getNiftyPcr(): Promise<PcrSnapshot | null> {
    // Return cached value if still fresh
    const now = Date.now();
    if (this.cache && this.cache.expiresAt > now) return this.cache.data;

    try {
      const client = createNseClient();

      // Step 1: Hit homepage to establish session cookie
      logger.debug("option_chain_session_init");
      await client.get(NSE_HOME, { responseType: "text", timeout: 10_000 });
      // Brief pause — NSE rejects immediate API calls without a small delay
      await new Promise((r) => setTimeout(r, 800));

      // Step 2: Fetch option chain
      const start = Date.now();
      const resp = await client.get(NSE_OPTION_CHAIN_NIFTY);
      logApiCall("nse", "option-chain-nifty", Date.now() - start);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const payload: any = resp.data;

      // Prefer pre-computed totals from 'filtered' section if available
      const filteredCE = payload?.filtered?.CE?.totOI ?? 0;
      const filteredPE = payload?.filtered?.PE?.totOI ?? 0;

      const rawRows: Array<{ strikePrice: number; CE?: { openInterest: number }; PE?: { openInterest: number } }> =
        payload?.records?.data ?? [];

      const nearestExpiry: string =
        payload?.records?.expiryDates?.[0] ?? "N/A";
      const expiryDates: string[] =
        payload?.records?.expiryDates ?? [];

      // Build per-strike OI table for Max Pain
      const strikeData = rawRows
        .filter((r) => r.strikePrice)
        .map((r) => ({
          strikePrice: r.strikePrice,
          ceOI: r.CE?.openInterest ?? 0,
          peOI: r.PE?.openInterest ?? 0,
        }));

      // Aggregate OI if filtered totals are zero
      const totalCallOI =
        filteredCE > 0
          ? filteredCE
          : strikeData.reduce((s, r) => s + r.ceOI, 0);
      const totalPutOI =
        filteredPE > 0
          ? filteredPE
          : strikeData.reduce((s, r) => s + r.peOI, 0);

      if (totalCallOI === 0) {
        logger.warn("option_chain_zero_oi", { symbol: "NIFTY" });
        return null;
      }

      const pcr = totalPutOI / totalCallOI;
      const { bias, interpretation } = interpretPcr(pcr);
      const maxPain = calcMaxPain(strikeData);

      // Format OI into readable label (e.g. 1250000 → "12.5L")
      const fmtOI = (n: number): string => {
        if (n >= 10_000_000) return `${(n / 10_000_000).toFixed(1)}Cr`;
        if (n >= 100_000) return `${(n / 100_000).toFixed(1)}L`;
        return n.toLocaleString("en-IN");
      };

      // Top 5 call OI strikes = resistance levels (call writers protect these)
      const topCallStrikes: StrikeOI[] = [...strikeData]
        .filter(r => r.ceOI > 0)
        .sort((a, b) => b.ceOI - a.ceOI)
        .slice(0, 5)
        .map(r => ({ strikePrice: r.strikePrice, openInterest: r.ceOI, oiLabel: fmtOI(r.ceOI) }));

      // Top 5 put OI strikes = support levels (put writers protect these)
      const topPutStrikes: StrikeOI[] = [...strikeData]
        .filter(r => r.peOI > 0)
        .sort((a, b) => b.peOI - a.peOI)
        .slice(0, 5)
        .map(r => ({ strikePrice: r.strikePrice, openInterest: r.peOI, oiLabel: fmtOI(r.peOI) }));

      // ATM strike = midpoint of OI-weighted strikes (rough approximation)
      const atmStrike =
        strikeData.length > 0
          ? Math.round(
              strikeData.reduce((s, r) => s + r.strikePrice * (r.ceOI + r.peOI), 0) /
                Math.max(1, strikeData.reduce((s, r) => s + r.ceOI + r.peOI, 0)) /
                50
            ) * 50
          : 0;

      const snapshot: PcrSnapshot = {
        pcr: Math.round(pcr * 100) / 100,
        bias,
        interpretation,
        nearestExpiry,
        expiryDates,
        maxPain,
        atmStrike,
        totalCallOI,
        totalPutOI,
        topCallStrikes,
        topPutStrikes,
        fetchedAt: todayISTStr(),
      };

      this.cache = { data: snapshot, expiresAt: now + CACHE_TTL_MS };
      logger.info("pcr_fetched", {
        pcr: snapshot.pcr,
        bias: snapshot.bias,
        maxPain: snapshot.maxPain,
        expiry: nearestExpiry,
      });

      return snapshot;
    } catch (err) {
      logError("OptionChainService.getNiftyPcr", err);
      return null; // fail-open
    }
  }
}

export const optionChainService = new OptionChainService();

/** Format a PcrSnapshot into a compact one-liner for embedding in reports */
export function formatPcrLine(pcr: PcrSnapshot | null): string {
  if (!pcr) return "PCR: unavailable (NSE data could not be fetched)";
  const biasEmoji = pcr.bias === "BULLISH" ? "🟢" : pcr.bias === "BEARISH" ? "🔴" : "🟡";
  return `PCR: ${pcr.pcr} ${biasEmoji} ${pcr.bias} | Max Pain: ₹${pcr.maxPain.toLocaleString("en-IN")} | Expiry: ${pcr.nearestExpiry}`;
}
