import {
  RSI,
  MACD,
  BollingerBands,
  ATR,
  SMA,
} from "technicalindicators";
import type { OHLCV, TechnicalIndicators, TrendDirection } from "../types/stock.js";
import { marketDataService } from "./marketDataService.js";
import { logError } from "../utils/logger.js";

function safeLastOf<T>(arr: T[]): T | null {
  return arr.length > 0 ? (arr[arr.length - 1] ?? null) : null;
}

function pickSupportResistance(
  ohlcv: OHLCV[],
  windowDays = 20
): { support: number | null; resistance: number | null } {
  const recent = ohlcv.slice(-windowDays);
  if (recent.length === 0) return { support: null, resistance: null };
  const lows = recent.map((c) => c.low);
  const highs = recent.map((c) => c.high);
  return {
    support: Math.min(...lows),
    resistance: Math.max(...highs),
  };
}

function classifyTrend(
  price: number,
  sma50: number | null,
  sma200: number | null,
  rsi: number | null
): TrendDirection {
  if (sma50 == null || sma200 == null) return "SIDEWAYS";
  if (price > sma50 && sma50 > sma200 && (rsi == null || rsi > 50)) return "BULLISH";
  if (price < sma50 && sma50 < sma200 && (rsi == null || rsi < 50)) return "BEARISH";
  if (rsi != null && (rsi > 70 || rsi < 30)) return "VOLATILE";
  return "SIDEWAYS";
}

export class TechnicalAnalysisService {
  async computeIndicators(
    symbol: string,
    niftyOhlcv?: OHLCV[]
  ): Promise<TechnicalIndicators | null> {
    try {
      const ohlcv = await marketDataService.getHistoricalOHLCV(symbol, 260);
      if (ohlcv.length < 20) return null;

      const closes = ohlcv.map((c) => c.close);
      const highs = ohlcv.map((c) => c.high);
      const lows = ohlcv.map((c) => c.low);
      const volumes = ohlcv.map((c) => c.volume);
      const currentPrice = closes[closes.length - 1] ?? 0;

      // RSI
      const rsiValues = RSI.calculate({ values: closes, period: 14 });
      const rsi14 = safeLastOf(rsiValues);

      // MACD
      const macdValues = MACD.calculate({
        values: closes,
        fastPeriod: 12,
        slowPeriod: 26,
        signalPeriod: 9,
        SimpleMAOscillator: false,
        SimpleMASignal: false,
      });
      const lastMacd = safeLastOf(macdValues);

      // Bollinger Bands
      const bbValues = BollingerBands.calculate({
        values: closes,
        period: 20,
        stdDev: 2,
      });
      const lastBb = safeLastOf(bbValues);

      // ATR
      const atrValues = ATR.calculate({ high: highs, low: lows, close: closes, period: 14 });
      const atr14 = safeLastOf(atrValues);

      // SMAs
      const sma20Vals = SMA.calculate({ values: closes, period: 20 });
      const sma50Vals = SMA.calculate({ values: closes, period: 50 });
      const sma100Vals = SMA.calculate({ values: closes, period: 100 });
      const sma200Vals = SMA.calculate({ values: closes, period: 200 });

      const sma20 = safeLastOf(sma20Vals);
      const sma50 = safeLastOf(sma50Vals);
      const sma100 = safeLastOf(sma100Vals);
      const sma200 = safeLastOf(sma200Vals);

      // Volume ratio (current vs 20-day avg)
      const recentVols = volumes.slice(-20);
      const avgVol = recentVols.reduce((a, b) => a + b, 0) / (recentVols.length || 1);
      const currentVol = volumes[volumes.length - 1] ?? 0;
      const volumeRatio = avgVol > 0 ? currentVol / avgVol : null;

      // Gap (today open vs yesterday close)
      const gapPercent =
        ohlcv.length >= 2
          ? ((ohlcv[ohlcv.length - 1]!.open - ohlcv[ohlcv.length - 2]!.close) /
              ohlcv[ohlcv.length - 2]!.close) *
            100
          : null;

      // Relative strength vs Nifty
      let relativeStrengthVsNifty: number | null = null;
      if (niftyOhlcv && niftyOhlcv.length >= 20 && ohlcv.length >= 20) {
        const stockReturn = (closes[closes.length - 1]! - closes[closes.length - 21]!) / closes[closes.length - 21]!;
        const niftyCloses = niftyOhlcv.map((c) => c.close);
        const niftyReturn =
          (niftyCloses[niftyCloses.length - 1]! - niftyCloses[niftyCloses.length - 21]!) /
          niftyCloses[niftyCloses.length - 21]!;
        relativeStrengthVsNifty = (stockReturn - niftyReturn) * 100;
      }

      const { support, resistance } = pickSupportResistance(ohlcv);
      const trend = classifyTrend(currentPrice, sma50, sma200, rsi14);

      return {
        rsi14,
        macd: lastMacd
          ? { macd: lastMacd.MACD ?? 0, signal: lastMacd.signal ?? 0, histogram: lastMacd.histogram ?? 0 }
          : null,
        sma20,
        sma50,
        sma100,
        sma200,
        bollingerBands: lastBb ? { upper: lastBb.upper, middle: lastBb.middle, lower: lastBb.lower } : null,
        atr14,
        volumeRatio,
        trend,
        supportLevel: support,
        resistanceLevel: resistance,
        relativeStrengthVsNifty,
        gapPercent,
      };
    } catch (err) {
      logError(`computeIndicators(${symbol})`, err);
      return null;
    }
  }

  scoreTechnical(ind: TechnicalIndicators, price: number): number {
    let score = 50; // neutral base

    // Trend (±20)
    if (ind.trend === "BULLISH") score += 20;
    else if (ind.trend === "BEARISH") score -= 20;
    else if (ind.trend === "VOLATILE") score -= 5;

    // RSI (±15)
    if (ind.rsi14 != null) {
      if (ind.rsi14 >= 40 && ind.rsi14 <= 60) score += 5;
      else if (ind.rsi14 > 60 && ind.rsi14 <= 70) score += 10;
      else if (ind.rsi14 > 70) score -= 10; // overbought
      else if (ind.rsi14 < 30) score -= 15; // oversold / panic
      else if (ind.rsi14 >= 30 && ind.rsi14 < 40) score -= 5;
    }

    // MACD (±10)
    if (ind.macd) {
      if (ind.macd.histogram > 0 && ind.macd.macd > ind.macd.signal) score += 10;
      else if (ind.macd.histogram < 0 && ind.macd.macd < ind.macd.signal) score -= 10;
    }

    // Price vs SMA200 (±10)
    if (ind.sma200 != null) {
      if (price > ind.sma200) score += 10;
      else score -= 10;
    }

    // Volume (±5)
    if (ind.volumeRatio != null) {
      if (ind.volumeRatio > 1.5 && ind.trend === "BULLISH") score += 5;
      else if (ind.volumeRatio > 1.5 && ind.trend === "BEARISH") score -= 5;
    }

    // Relative strength vs Nifty (±5)
    if (ind.relativeStrengthVsNifty != null) {
      if (ind.relativeStrengthVsNifty > 2) score += 5;
      else if (ind.relativeStrengthVsNifty < -2) score -= 5;
    }

    return Math.max(0, Math.min(100, score));
  }
}

export const technicalAnalysisService = new TechnicalAnalysisService();
