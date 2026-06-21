import https from "node:https";
import axios from "axios";
import axiosRetry, { exponentialDelay } from "axios-retry";
import { appConfig, isUrlAllowed } from "../config.js";
import { cacheService } from "./cacheService.js";
import { logApiCall, logError, logger } from "../utils/logger.js";
import { sanitiseExternalText, containsInjection } from "../utils/validators.js";
import type { NewsArticle } from "../types/stock.js";
import type { SentimentLabel } from "../types/stock.js";
import { periodStartDate } from "../utils/date.js";
import { getStockMeta } from "../data/universes.js";

const httpClient = axios.create({
  timeout: 10_000,
  httpsAgent: new https.Agent({ rejectUnauthorized: false }),
});
// Only 1 retry for the primary providers so we fail-fast to RSS
axiosRetry(httpClient, { retries: 1, retryDelay: exponentialDelay });

// ─────────────────────────────────────────────────────────────────────────────
// RSS Fallback — Indian financial news feeds that work on corporate networks
// (no API key, plain HTTP, corporate SSL inspection handled by rejectUnauthorized:false)
// ─────────────────────────────────────────────────────────────────────────────
const RSS_FEEDS = [
  { name: "Economic Times Markets", url: "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms" },
  { name: "Economic Times Stocks",  url: "https://economictimes.indiatimes.com/markets/stocks/rssfeeds/2146842.cms" },
  { name: "LiveMint Markets",       url: "https://www.livemint.com/rss/markets" },
  { name: "NDTV Profit",            url: "https://feeds.feedburner.com/ndtvprofit-latest" },
];

interface RssItem { title: string; link: string; description: string; pubDate: string; source: string; }

/** Extract text content from a single XML tag (handles CDATA and plain text). */
function extractTag(xml: string, tag: string): string {
  const re = new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([\\s\\S]*?))<\\/${tag}>`, "i");
  const m = re.exec(xml);
  if (!m) return "";
  return (m[1] ?? m[2] ?? "").trim();
}

/** Parse RSS feed XML text into RssItem array. */
function parseRss(xml: string, sourceName: string): RssItem[] {
  const items: RssItem[] = [];
  // Split on <item> boundaries
  const itemRe = /<item[\s>]([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRe.exec(xml)) !== null) {
    const block = match[1] ?? "";
    const title = extractTag(block, "title").trim();
    if (!title) continue;
    items.push({
      title,
      link:        extractTag(block, "link") || extractTag(block, "guid"),
      description: extractTag(block, "description"),
      pubDate:     extractTag(block, "pubDate"),
      source:      sourceName,
    });
  }
  return items;
}

/** Score an RssItem against query keywords — higher = more relevant. */
function rssRelevanceScore(item: RssItem, queryWords: string[]): number {
  const haystack = (item.title + " " + item.description).toLowerCase();
  return queryWords.filter((w) => w.length > 2 && haystack.includes(w)).length;
}

/** Fetch and filter RSS items for a given query. */
async function fetchFromRss(query: string, maxArticles = 15): Promise<RssItem[]> {
  const queryWords = query.toLowerCase().split(/\s+/);
  const allItems: (RssItem & { _score: number })[] = [];

  await Promise.allSettled(
    RSS_FEEDS.map(async (feed) => {
      try {
        const resp = await axios.get<string>(feed.url, {
          timeout: 8_000,
          httpsAgent: new https.Agent({ rejectUnauthorized: false }),
          headers: { "User-Agent": "Mozilla/5.0 (compatible; IndianMarketMCP/1.0)" },
          responseType: "text",
        });
        const items = parseRss(resp.data as string, feed.name);
        for (const item of items) {
          const score = rssRelevanceScore(item, queryWords);
          if (score > 0 || queryWords.length <= 1) {
            allItems.push({ ...item, _score: score });
          }
        }
      } catch (err) {
        logger.debug(`rss_fetch_failed: ${feed.name}`, { err });
      }
    })
  );

  allItems.sort((a, b) => b._score - a._score);
  return allItems.slice(0, maxArticles);
}

// Simple rule-based sentiment classifier
function classifySentiment(text: string): { label: SentimentLabel; score: number } {
  const lower = text.toLowerCase();

  // "buy" and "sell" are deliberately excluded — they appear in advice-language
  // headlines and would conflate investment advice with news sentiment, which
  // could misclassify neutral news as positive/negative.
  const positiveWords = [
    "profit", "growth", "record", "beat", "surge", "rally", "strong", "upgrade",
    "order", "win", "expansion", "outperform", "raise",
    "acquisition", "dividend", "bonus", "buyback", "gain",
  ];
  const negativeWords = [
    "loss", "decline", "fall", "drop", "miss", "weak", "downgrade",
    "fraud", "penalty", "fine", "sebi", "probe", "investigation", "default",
    "insolvency", "layoff", "concern", "crash",
    "erosion", "write-off", "downside", "disappointing", "bearish",
  ];

  const posCount = positiveWords.filter((w) => lower.includes(w)).length;
  const negCount = negativeWords.filter((w) => lower.includes(w)).length;
  const total = posCount + negCount;

  if (total === 0) return { label: "NEUTRAL", score: 50 };

  const ratio = posCount / total;
  if (ratio > 0.7) return { label: "POSITIVE", score: 50 + ratio * 50 };
  if (ratio < 0.3) return { label: "NEGATIVE", score: 50 - (1 - ratio) * 50 };
  if (ratio >= 0.4 && ratio <= 0.6) return { label: "NEUTRAL", score: 50 };
  return { label: "UNCLEAR", score: 50 };
}

function sentimentFromProviderScore(rawScore: number | null | undefined): { label: SentimentLabel; score: number } {
  if (rawScore == null || Number.isNaN(rawScore)) {
    return { label: "NEUTRAL", score: 50 };
  }

  const normalized = Math.max(-1, Math.min(1, rawScore));
  if (normalized >= 0.2) {
    return { label: "POSITIVE", score: Math.round(50 + normalized * 50) };
  }
  if (normalized <= -0.2) {
    return { label: "NEGATIVE", score: Math.round(50 + normalized * 50) };
  }
  return { label: "NEUTRAL", score: 50 };
}

export class NewsService {
  async fetchNewsForSymbol(
    symbol: string,
    dateRange: "today" | "3d" | "7d" | "30d" = "3d"
  ): Promise<NewsArticle[]> {
    const cacheKey = `news:${symbol}:${dateRange}`;
    const cached = cacheService.getNews<NewsArticle[]>(cacheKey);
    if (cached) return cached;

    const bareSymbol = symbol.replace(/\.(NS|BO)$/, "");
    const meta = getStockMeta(symbol);
    const query = meta?.companyName
      ? `"${meta.companyName}" ${bareSymbol} India stock`
      : `${bareSymbol} India stock`;
    const articles = await this.fetchByConfiguredProvider(query, dateRange);

    cacheService.setNews(cacheKey, articles);
    return articles;
  }

  async fetchNewsForSector(
    sector: string,
    dateRange: "today" | "3d" | "7d" | "30d" = "3d"
  ): Promise<NewsArticle[]> {
    const safeSector = sanitiseExternalText(sector, 50).replace(/[^A-Za-z0-9 ]/g, "");
    const cacheKey = `news:sector:${safeSector}:${dateRange}`;
    const cached = cacheService.getNews<NewsArticle[]>(cacheKey);
    if (cached) return cached;

    const query = `${safeSector} sector India stock market`;
    const articles = await this.fetchByConfiguredProvider(query, dateRange);

    cacheService.setNews(cacheKey, articles);
    return articles;
  }

  async fetchMarketNews(dateRange: "today" | "3d" | "7d" | "30d" = "today"): Promise<NewsArticle[]> {
    const cacheKey = `news:market:${dateRange}`;
    const cached = cacheService.getNews<NewsArticle[]>(cacheKey);
    if (cached) return cached;

    const articles = await this.fetchByConfiguredProvider(
      "NSE BSE Nifty India stock market",
      dateRange
    );
    cacheService.setNews(cacheKey, articles);
    return articles;
  }

  private async fetchByConfiguredProvider(
    query: string,
    dateRange: "today" | "3d" | "7d" | "30d"
  ): Promise<NewsArticle[]> {
    // ── Tier 1: configured primary provider ──
    let articles: NewsArticle[] = [];
    try {
      if (appConfig.newsProvider === "newsapi") {
        articles = await this.fetchFromNewsApi(query, dateRange);
      } else {
        articles = await this.fetchFromMarketaux(query, dateRange);
      }
    } catch {
      // swallow — fall through
    }
    if (articles.length > 0) return articles;

    // ── Tier 2: the OTHER provider ──
    try {
      if (appConfig.newsProvider === "newsapi") {
        articles = await this.fetchFromMarketaux(query, dateRange);
      } else {
        articles = await this.fetchFromNewsApi(query, dateRange);
      }
    } catch {
      // swallow — fall through
    }
    if (articles.length > 0) {
      logger.info("news_fallback_tier2_used", { query });
      return articles;
    }

    // ── Tier 3: RSS feeds (always works on corporate network) ──
    logger.info("news_rss_fallback_used", { query });
    return this.rssToArticles(await fetchFromRss(query, 15));
  }

  /** Convert raw RSS items into NewsArticle objects. */
  private rssToArticles(items: RssItem[]): NewsArticle[] {
    return items.map((item) => {
      const rawTitle = item.title;
      const rawDesc  = item.description;

      if (containsInjection(rawTitle) || containsInjection(rawDesc)) {
        logger.warn("injection_attempt_in_rss_news", { rawTitle });
      }

      const sanitisedTitle = sanitiseExternalText(rawTitle, 200);
      const sanitisedDesc  = sanitiseExternalText(rawDesc,  300);
      const combined       = `${sanitisedTitle} ${sanitisedDesc}`;
      const { label, score } = classifySentiment(combined);

      return {
        title:          sanitisedTitle,
        description:    sanitisedDesc || null,
        url:            item.link,
        source:         sanitiseExternalText(item.source, 80),
        publishedAt:    item.pubDate ? new Date(item.pubDate) : new Date(),
        sentiment:      label,
        sentimentScore: score,
        sanitizedTitle: sanitisedTitle,
      } satisfies NewsArticle;
    });
  }

  private async fetchFromMarketaux(
    query: string,
    dateRange: "today" | "3d" | "7d" | "30d"
  ): Promise<NewsArticle[]> {
    if (!appConfig.marketauxApiToken) {
      logger.warn("marketaux_api_token_missing");
      return [];
    }

    const url = `${appConfig.marketauxBaseUrl}/news/all`;
    if (!isUrlAllowed(appConfig.marketauxBaseUrl)) {
      logger.error("marketaux_url_not_allowlisted", { url });
      return [];
    }

    try {
      const start = Date.now();
      const resp = await httpClient.get(url, {
        params: {
          api_token: appConfig.marketauxApiToken,
          search: query,
          countries: "in",
          language: "en",
          limit: 20,
          page: 1,
          group_similar: "true",
          must_have_entities: "true",
          published_after: periodStartDate(dateRange).toISOString(),
        },
      });
      logApiCall("marketaux", "news/all", Date.now() - start);

      const rawArticles: Array<{
        title?: string;
        description?: string;
        snippet?: string;
        url?: string;
        source?: string;
        published_at?: string;
        entities?: Array<{ sentiment_score?: number | null }>;
      }> = resp.data?.data ?? [];

      return rawArticles
        .filter((a) => a.title && a.url)
        .map((a) => {
          const rawTitle = a.title ?? "";
          const rawDesc = a.description ?? a.snippet ?? "";

          if (containsInjection(rawTitle) || containsInjection(rawDesc)) {
            logger.warn("injection_attempt_in_news", { rawTitle });
          }

          const sanitisedTitle = sanitiseExternalText(rawTitle, 200);
          const sanitisedDesc = sanitiseExternalText(rawDesc, 300);
          const entityScores = (a.entities ?? [])
            .map((e) => e.sentiment_score)
            .filter((v): v is number => typeof v === "number");

          const providerScore =
            entityScores.length > 0
              ? entityScores.reduce((sum, val) => sum + val, 0) / entityScores.length
              : null;

          const fallback = classifySentiment(`${sanitisedTitle} ${sanitisedDesc}`);
          const sentiment = providerScore == null
            ? fallback
            : sentimentFromProviderScore(providerScore);

          return {
            title: sanitisedTitle,
            description: sanitisedDesc || null,
            url: a.url ?? "",
            source: sanitiseExternalText(a.source ?? "Unknown", 80),
            publishedAt: new Date(a.published_at ?? Date.now()),
            sentiment: sentiment.label,
            sentimentScore: sentiment.score,
            sanitizedTitle: sanitisedTitle,
          } satisfies NewsArticle;
        });
    } catch (err) {
      logError("fetchFromMarketaux", err);
      return [];
    }
  }

  private async fetchFromNewsApi(
    query: string,
    dateRange: "today" | "3d" | "7d" | "30d"
  ): Promise<NewsArticle[]> {
    if (!appConfig.newsApiKey) {
      logger.warn("news_api_key_missing");
      return [];
    }

    const url = `${appConfig.newsApiBaseUrl}/everything`;
    if (!isUrlAllowed(appConfig.newsApiBaseUrl)) {
      logger.error("news_url_not_allowlisted", { url });
      return [];
    }

    const from = periodStartDate(dateRange).toISOString();

    try {
      const start = Date.now();
      const resp = await httpClient.get(url, {
        params: {
          q: query,
          from,
          sortBy: "publishedAt",
          language: "en",
          pageSize: 20,
        },
        headers: { "X-Api-Key": appConfig.newsApiKey },
      });
      logApiCall("newsapi", "everything", Date.now() - start);

      const rawArticles: Array<{
        title?: string;
        description?: string;
        url?: string;
        source?: { name?: string };
        publishedAt?: string;
      }> = resp.data?.articles ?? [];

      return rawArticles
        .filter((a) => a.title && a.url)
        .map((a) => {
          const rawTitle = a.title ?? "";
          const rawDesc = a.description ?? "";

          // Prompt-injection defence: log and redact if injection detected
          if (containsInjection(rawTitle) || containsInjection(rawDesc)) {
            logger.warn("injection_attempt_in_news", { rawTitle });
          }

          const sanitisedTitle = sanitiseExternalText(rawTitle, 200);
          const sanitisedDesc = sanitiseExternalText(rawDesc, 300);

          const combined = `${sanitisedTitle} ${sanitisedDesc}`;
          const { label, score } = classifySentiment(combined);

          return {
            title: sanitisedTitle,
            description: sanitisedDesc || null,
            url: a.url ?? "",
            source: sanitiseExternalText(a.source?.name ?? "Unknown", 80),
            publishedAt: new Date(a.publishedAt ?? Date.now()),
            sentiment: label,
            sentimentScore: score,
            sanitizedTitle: sanitisedTitle,
          } satisfies NewsArticle;
        });
    } catch (err) {
      logError("fetchFromNewsApi", err);
      return [];
    }
  }

  /** Directly fetch news from RSS feeds — useful when APIs are unavailable. */
  async fetchFromRssDirect(query: string, maxArticles = 15): Promise<NewsArticle[]> {
    return this.rssToArticles(await fetchFromRss(query, maxArticles));
  }

  scoreNewssentiment(articles: NewsArticle[]): number {
    if (articles.length === 0) return 50;

    const avgScore =
      articles.reduce((sum, a) => sum + a.sentimentScore, 0) / articles.length;

    // Recency weighting: newer articles count more
    const now = Date.now();
    let weightedSum = 0;
    let totalWeight = 0;
    for (const a of articles) {
      const ageDays = (now - a.publishedAt.getTime()) / (1000 * 60 * 60 * 24);
      const weight = Math.max(0.1, 1 - ageDays / 30);
      weightedSum += a.sentimentScore * weight;
      totalWeight += weight;
    }
    const weighted = totalWeight > 0 ? weightedSum / totalWeight : avgScore;
    return Math.max(0, Math.min(100, weighted));
  }
}

export const newsService = new NewsService();
