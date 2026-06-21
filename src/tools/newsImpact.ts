import { z } from "zod";
import { NewsImpactInputSchema } from "../utils/validators.js";
import { newsService } from "../services/newsService.js";
import { aggregateSentiment } from "../services/sentimentService.js";
import type { NewsImpactReport } from "../types/report.js";
import { DISCLAIMER } from "../types/report.js";
import { formatNewsImpact } from "../utils/formatters.js";
import { logToolCall } from "../utils/logger.js";
import { formatIST } from "../utils/date.js";

type Input = z.infer<typeof NewsImpactInputSchema>;

const SENTIMENT_EXPLANATION: Record<string, (score: number) => string> = {
  POSITIVE: (s) => `Positive news coverage (score: ${s.toFixed(0)}/100). Potentially supportive for price sentiment. Needs confirmation with price action.`,
  NEGATIVE: (s) => `Negative news coverage (score: ${s.toFixed(0)}/100). May create selling pressure or uncertainty. Monitor closely.`,
  NEUTRAL: (s) => `Neutral news coverage (score: ${s.toFixed(0)}/100). No strong directional cue from news alone.`,
  UNCLEAR: (s) => `Mixed or unclear news signals (score: ${s.toFixed(0)}/100). Proceed with caution and verify with other data sources.`,
};

export async function getNewsImpact(rawInput: unknown): Promise<{ markdown: string; data: NewsImpactReport }> {
  const input = NewsImpactInputSchema.parse(rawInput) as Input;
  logToolCall("get_news_impact", input);

  let articles;
  if (input.symbol) {
    articles = await newsService.fetchNewsForSymbol(input.symbol, input.dateRange);
  } else if (input.sector) {
    articles = await newsService.fetchNewsForSector(input.sector, input.dateRange);
  } else {
    articles = await newsService.fetchMarketNews(input.dateRange);
  }

  const aggregateSent = aggregateSentiment(articles);

  const formattedArticles = articles.slice(0, 15).map((a) => ({
    headline: a.sanitizedTitle,
    source: a.source,
    publishedAt: formatIST(a.publishedAt, "yyyy-MM-dd HH:mm"),
    sentiment: a.sentiment,
    sentimentScore: a.sentimentScore,
    impactExplanation: SENTIMENT_EXPLANATION[a.sentiment]?.(a.sentimentScore)
      ?? `Sentiment: ${a.sentiment}`,
  }));

  const positiveCount = articles.filter((a) => a.sentiment === "POSITIVE").length;
  const negativeCount = articles.filter((a) => a.sentiment === "NEGATIVE").length;
  const neutralCount = articles.filter((a) => a.sentiment === "NEUTRAL").length;

  const overallSummary = buildSummary(
    input.symbol ?? input.sector ?? "the market",
    input.dateRange,
    articles.length,
    positiveCount,
    negativeCount,
    neutralCount,
    aggregateSent
  );

  const report: NewsImpactReport = {
    symbol: input.symbol,
    sector: input.sector,
    dateRange: input.dateRange,
    articles: formattedArticles,
    aggregateSentiment: aggregateSent,
    overallSummary,
    disclaimer: DISCLAIMER,
  };

  return { markdown: formatNewsImpact(report), data: report };
}

function buildSummary(
  subject: string,
  dateRange: string,
  total: number,
  positive: number,
  negative: number,
  neutral: number,
  sentiment: string
): string {
  if (total === 0) {
    return `No news found for ${subject} in the ${dateRange} period. This may be due to missing API key, low coverage, or a quiet news day.`;
  }

  return (
    `In the ${dateRange} period, ${total} news items were found for ${subject}. ` +
    `Breakdown: ${positive} positive, ${negative} negative, ${neutral} neutral. ` +
    `Aggregate sentiment: **${sentiment}**. ` +
    (sentiment === "NEGATIVE"
      ? "The negative news flow warrants caution. Verify whether the news represents a fundamental change or short-term noise."
      : sentiment === "POSITIVE"
      ? "Positive news flow is present, but news sentiment alone is not sufficient for research decisions."
      : "No strong directional news signal. Consider other indicators alongside news.")
  );
}
