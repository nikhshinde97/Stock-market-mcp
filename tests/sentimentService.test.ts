import { aggregateSentiment, sectorTrendFromQuotes, scoreSector } from "../src/services/sentimentService.js";
import type { NewsArticle } from "../src/types/stock.js";

function makeArticle(sentiment: NewsArticle["sentiment"], score: number): NewsArticle {
  return {
    title: "test headline",
    description: null,
    url: "https://example.com",
    source: "TestSource",
    publishedAt: new Date(),
    sentiment,
    sentimentScore: score,
    sanitizedTitle: "test headline",
  };
}

describe("aggregateSentiment", () => {
  it("returns NEUTRAL for empty articles", () => {
    expect(aggregateSentiment([])).toBe("NEUTRAL");
  });

  it("returns dominant sentiment", () => {
    const articles = [
      makeArticle("POSITIVE", 80),
      makeArticle("POSITIVE", 75),
      makeArticle("NEGATIVE", 20),
    ];
    expect(aggregateSentiment(articles)).toBe("POSITIVE");
  });

  it("returns NEGATIVE when most articles are negative", () => {
    const articles = [
      makeArticle("NEGATIVE", 20),
      makeArticle("NEGATIVE", 15),
      makeArticle("POSITIVE", 80),
    ];
    expect(aggregateSentiment(articles)).toBe("NEGATIVE");
  });
});

describe("sectorTrendFromQuotes", () => {
  it("returns BULLISH for positive average change", () => {
    expect(sectorTrendFromQuotes([1.5, 2.0, 1.8])).toBe("BULLISH");
  });

  it("returns BEARISH for negative average change", () => {
    expect(sectorTrendFromQuotes([-2.0, -1.5, -1.8])).toBe("BEARISH");
  });

  it("returns SIDEWAYS for near-zero average change", () => {
    expect(sectorTrendFromQuotes([0.2, -0.3, 0.1])).toBe("SIDEWAYS");
  });

  it("returns VOLATILE for high spread despite neutral average", () => {
    // avg ~0 but spread = 8 (> 4 threshold)
    expect(sectorTrendFromQuotes([4, -4])).toBe("VOLATILE");
  });

  it("returns SIDEWAYS for empty array", () => {
    expect(sectorTrendFromQuotes([])).toBe("SIDEWAYS");
  });
});

describe("scoreSector", () => {
  it("returns a score between 0 and 100", () => {
    const sector = {
      name: "IT",
      trend: "BULLISH" as const,
      changePercent: 1.5,
      topStocks: [],
      weakStocks: [],
      newsImpact: "POSITIVE" as const,
      riskLevel: "LOW" as const,
    };
    const score = scoreSector(sector);
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
  });

  it("bullish sector with positive news scores higher than bearish with negative news", () => {
    const bull = {
      name: "IT", trend: "BULLISH" as const, changePercent: 2,
      topStocks: [], weakStocks: [], newsImpact: "POSITIVE" as const, riskLevel: "LOW" as const,
    };
    const bear = {
      name: "METALS", trend: "BEARISH" as const, changePercent: -2,
      topStocks: [], weakStocks: [], newsImpact: "NEGATIVE" as const, riskLevel: "HIGH" as const,
    };
    expect(scoreSector(bull)).toBeGreaterThan(scoreSector(bear));
  });
});
