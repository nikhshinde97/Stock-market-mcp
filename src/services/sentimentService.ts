import type { NewsArticle, SectorData, TrendDirection } from "../types/stock.js";
import type { SentimentLabel } from "../types/stock.js";

export function aggregateSentiment(articles: NewsArticle[]): SentimentLabel {
  if (articles.length === 0) return "NEUTRAL";

  const counts: Record<SentimentLabel, number> = {
    POSITIVE: 0,
    NEGATIVE: 0,
    NEUTRAL: 0,
    UNCLEAR: 0,
  };

  for (const a of articles) {
    counts[a.sentiment]++;
  }

  const max = Math.max(...Object.values(counts));
  const dominant = (Object.keys(counts) as SentimentLabel[]).find(
    (k) => counts[k] === max
  );
  return dominant ?? "NEUTRAL";
}

export function sectorNewsScore(sectorName: string, articles: NewsArticle[]): number {
  const relevant = articles.filter(
    (a) =>
      a.sanitizedTitle.toLowerCase().includes(sectorName.toLowerCase()) ||
      (a.description ?? "").toLowerCase().includes(sectorName.toLowerCase())
  );
  if (relevant.length === 0) return 50;
  const avg = relevant.reduce((s, a) => s + a.sentimentScore, 0) / relevant.length;
  return Math.max(0, Math.min(100, avg));
}

export function sectorTrendFromQuotes(
  changePercents: number[]
): TrendDirection {
  if (changePercents.length === 0) return "SIDEWAYS";
  const avg = changePercents.reduce((a, b) => a + b, 0) / changePercents.length;
  if (avg > 1) return "BULLISH";
  if (avg < -1) return "BEARISH";
  const spread = Math.max(...changePercents) - Math.min(...changePercents);
  if (spread > 4) return "VOLATILE";
  return "SIDEWAYS";
}

export function scoreSector(sector: SectorData): number {
  let score = 50;
  if (sector.trend === "BULLISH") score += 25;
  else if (sector.trend === "BEARISH") score -= 25;
  else if (sector.trend === "VOLATILE") score -= 10;

  if (sector.newsImpact === "POSITIVE") score += 15;
  else if (sector.newsImpact === "NEGATIVE") score -= 15;

  if (sector.changePercent > 2) score += 10;
  else if (sector.changePercent < -2) score -= 10;

  return Math.max(0, Math.min(100, score));
}
