import { TechnicalAnalysisService } from "../src/services/technicalAnalysisService.js";
import { mockOHLCV } from "./marketData.mock.js";

const service = new TechnicalAnalysisService();

describe("TechnicalAnalysisService.scoreTechnical", () => {
  it("returns a score between 0 and 100", () => {
    const mockInd = {
      rsi14: 55,
      macd: { macd: 1, signal: 0.5, histogram: 0.5 },
      sma20: 950,
      sma50: 900,
      sma100: 850,
      sma200: 800,
      bollingerBands: null,
      atr14: 15,
      volumeRatio: 1.2,
      trend: "BULLISH" as const,
      supportLevel: 900,
      resistanceLevel: 1050,
      relativeStrengthVsNifty: 3,
      gapPercent: 0.5,
    };
    const score = service.scoreTechnical(mockInd, 1000);
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
  });

  it("gives higher score for bullish trend + good RSI than bearish trend", () => {
    const bullish = {
      rsi14: 58, macd: { macd: 1, signal: 0.5, histogram: 0.5 },
      sma20: null, sma50: 950, sma100: null, sma200: 900,
      bollingerBands: null, atr14: 10, volumeRatio: 1.3,
      trend: "BULLISH" as const, supportLevel: null, resistanceLevel: null,
      relativeStrengthVsNifty: 2, gapPercent: null,
    };
    const bearish = {
      ...bullish,
      rsi14: 35,
      macd: { macd: -1, signal: -0.5, histogram: -0.5 },
      trend: "BEARISH" as const,
      sma200: 1100,
    };
    const bullScore = service.scoreTechnical(bullish, 1000);
    const bearScore = service.scoreTechnical(bearish, 1000);
    expect(bullScore).toBeGreaterThan(bearScore);
  });

  it("penalises overbought RSI (> 70)", () => {
    const overbought = {
      rsi14: 78, macd: null, sma20: null, sma50: null, sma100: null, sma200: null,
      bollingerBands: null, atr14: null, volumeRatio: null,
      trend: "SIDEWAYS" as const, supportLevel: null, resistanceLevel: null,
      relativeStrengthVsNifty: null, gapPercent: null,
    };
    const normal = { ...overbought, rsi14: 55 };
    expect(service.scoreTechnical(overbought, 1000)).toBeLessThan(service.scoreTechnical(normal, 1000));
  });
});
