/**
 * Web Search Tools — integrated into indian-market-mcp
 *
 * Provides three tools previously served by the separate web-search Python MCP:
 *   • web_search   — DuckDuckGo web search (RSS fallback on corporate networks)
 *   • search_news  — DuckDuckGo news search (RSS fallback on corporate networks)
 *   • fetch_url    — Fetch and extract readable content from any URL
 *
 * All RSS fallback feeds are Indian financial sources that work on corporate
 * networks without rate limits or bot detection.
 */

import https from "node:https";
import * as cheerio from "cheerio";
import axios from "axios";
import { logger } from "../utils/logger.js";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const DEFAULT_TIMEOUT = 15_000;
const DEFAULT_MAX = 5;

const httpsAgent = new https.Agent({ rejectUnauthorized: false });

const httpClient = axios.create({
  timeout: DEFAULT_TIMEOUT,
  httpsAgent,
  headers: { "User-Agent": USER_AGENT },
});

// ─── RSS Feeds ────────────────────────────────────────────────────────────────

const RSS_FEEDS = [
  {
    name: "Economic Times Markets",
    url: "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms",
  },
  {
    name: "Economic Times Stocks",
    url: "https://economictimes.indiatimes.com/markets/stocks/rssfeeds/2146842.cms",
  },
  { name: "LiveMint Markets", url: "https://www.livemint.com/rss/markets" },
  {
    name: "NDTV Profit",
    url: "https://feeds.feedburner.com/ndtvprofit-latest",
  },
];

interface RssItem {
  title: string;
  url: string;
  body: string;
  date: string;
  source: string;
}

function extractCdata(raw: string): string {
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
}

async function fetchRss(feedUrl: string): Promise<RssItem[]> {
  try {
    const resp = await httpClient.get<string>(feedUrl, {
      responseType: "text",
    });
    const $ = cheerio.load(resp.data, { xmlMode: true });
    const items: RssItem[] = [];
    $("item").each((_, el) => {
      const title = extractCdata($(el).find("title").text()).trim();
      const link =
        $(el).find("link").text().trim() ||
        $(el).find("guid").text().trim();
      const desc = extractCdata($(el).find("description").text()).trim();
      const date = $(el).find("pubDate").text().trim();
      if (title) {
        items.push({
          title,
          url: link,
          body: desc.replace(/<[^>]+>/g, "").slice(0, 200),
          date,
          source: feedUrl,
        });
      }
    });
    return items;
  } catch {
    return [];
  }
}

async function rssFallback(query: string, maxResults: number): Promise<RssItem[]> {
  const queryWords = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2);

  const allItems: Array<RssItem & { _score: number; _feed: string }> = [];

  await Promise.all(
    RSS_FEEDS.map(async (feed) => {
      const items = await fetchRss(feed.url);
      for (const item of items) {
        const text = `${item.title} ${item.body}`.toLowerCase();
        const score = queryWords.filter((w) => text.includes(w)).length;
        if (score > 0 || queryWords.length === 0) {
          allItems.push({ ...item, _score: score, _feed: feed.name });
        }
      }
    })
  );

  return allItems
    .sort((a, b) => b._score - a._score)
    .slice(0, maxResults)
    .map(({ _score: _s, _feed, ...rest }) => ({ ...rest, source: _feed }));
}

// ─── DuckDuckGo helpers ────────────────────────────────────────────────────────

interface DdgResult {
  title: string;
  url: string;
  body: string;
}

/** Parse DuckDuckGo lite HTML search results */
function parseDdgLite(html: string): DdgResult[] {
  const $ = cheerio.load(html);
  const results: DdgResult[] = [];

  $("table tr").each((_, row) => {
    const link = $(row).find("a.result-link");
    const snippet = $(row).find("td.result-snippet");
    if (link.length && link.text().trim()) {
      results.push({
        title: link.text().trim(),
        url: link.attr("href") ?? "",
        body: snippet.text().trim().slice(0, 250),
      });
    }
  });
  return results;
}

async function ddgWebSearch(query: string, maxResults: number): Promise<DdgResult[]> {
  try {
    const resp = await httpClient.get<string>(
      `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}&kl=in-en`,
      {
        responseType: "text",
        headers: {
          Accept: "text/html",
          Referer: "https://lite.duckduckgo.com/",
        },
      }
    );
    const results = parseDdgLite(resp.data);
    return results.slice(0, maxResults);
  } catch (e) {
    logger.warn("ddg_web_search_failed", { error: String(e) });
    return [];
  }
}

async function ddgNewsSearch(query: string, maxResults: number): Promise<DdgResult[]> {
  try {
    // DDG news via lite with ia=news param
    const resp = await httpClient.get<string>(
      `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query + " news")}&kl=in-en`,
      {
        responseType: "text",
        headers: { Accept: "text/html", Referer: "https://lite.duckduckgo.com/" },
      }
    );
    const results = parseDdgLite(resp.data);
    return results.slice(0, maxResults);
  } catch {
    return [];
  }
}

// ─── Tool implementations ─────────────────────────────────────────────────────

export interface WebSearchInput {
  query: string;
  max_results?: number;
  region?: string;
}

export interface FetchUrlInput {
  url: string;
  extract_main_content?: boolean;
  max_chars?: number;
}

export async function webSearch(rawInput: unknown): Promise<{ markdown: string; data: DdgResult[] }> {
  const input = rawInput as WebSearchInput;
  const query = String(input.query ?? "").slice(0, 300);
  const maxResults = Math.min(Number(input.max_results ?? DEFAULT_MAX), 10);

  // Try DuckDuckGo first
  const ddgResults = await ddgWebSearch(query, maxResults);

  if (ddgResults.length > 0) {
    const lines = [
      `# Web Search: ${query}`,
      `_${ddgResults.length} results via DuckDuckGo_\n`,
    ];
    ddgResults.forEach((r, i) => {
      lines.push(`## ${i + 1}. ${r.title}`);
      lines.push(`**URL:** ${r.url}`);
      if (r.body) lines.push(r.body);
      lines.push("");
    });
    lines.push("_Use `fetch_url` to get full content from any URL above._");
    return { markdown: lines.join("\n"), data: ddgResults };
  }

  // Fallback: RSS financial feeds
  logger.info("web_search_rss_fallback", { query });
  const rssResults = await rssFallback(query, maxResults);

  if (rssResults.length === 0) {
    return {
      markdown: `# Web Search: ${query}\n\n_No results found. DuckDuckGo may be rate-limited and RSS feeds returned nothing for this query._`,
      data: [],
    };
  }

  const lines = [
    `# Web Search: ${query}`,
    `_${rssResults.length} results via Financial RSS fallback (ET / Mint / NDTV)_\n`,
  ];
  rssResults.forEach((r, i) => {
    lines.push(`## ${i + 1}. ${r.title}`);
    lines.push(`**Source:** ${r.source} | **Date:** ${r.date || "N/A"}`);
    lines.push(`**URL:** ${r.url}`);
    if (r.body) lines.push(r.body);
    lines.push("");
  });
  return { markdown: lines.join("\n"), data: rssResults };
}

export async function searchNews(rawInput: unknown): Promise<{ markdown: string; data: unknown[] }> {
  const input = rawInput as WebSearchInput;
  const query = String(input.query ?? "").slice(0, 300);
  const maxResults = Math.min(Number(input.max_results ?? DEFAULT_MAX), 10);

  // Try DuckDuckGo news first
  const ddgResults = await ddgNewsSearch(query, maxResults);

  if (ddgResults.length > 0) {
    const lines = [
      `# News: ${query}`,
      `_${ddgResults.length} articles via DuckDuckGo_\n`,
    ];
    ddgResults.forEach((r, i) => {
      lines.push(`## ${i + 1}. ${r.title}`);
      lines.push(`**URL:** ${r.url}`);
      if (r.body) lines.push(r.body);
      lines.push("");
    });
    return { markdown: lines.join("\n"), data: ddgResults };
  }

  // Fallback: financial RSS feeds (always works on corporate networks)
  logger.info("search_news_rss_fallback", { query });
  const rssResults = await rssFallback(query, maxResults);

  if (rssResults.length === 0) {
    return {
      markdown: `# News: ${query}\n\n_No news found. DuckDuckGo rate-limited; RSS feeds returned nothing — check network._`,
      data: [],
    };
  }

  const lines = [
    `# News: ${query}`,
    `_${rssResults.length} articles via Financial RSS (ET Markets / LiveMint / NDTV Profit)_\n`,
  ];
  rssResults.forEach((r, i) => {
    lines.push(`## ${i + 1}. ${r.title}`);
    lines.push(`**Source:** ${r.source} | **Date:** ${r.date || "N/A"}`);
    lines.push(`**URL:** ${r.url}`);
    if (r.body) lines.push(r.body);
    lines.push("");
  });
  return { markdown: lines.join("\n"), data: rssResults };
}

export async function fetchUrl(rawInput: unknown): Promise<{ markdown: string; data: unknown }> {
  const input = rawInput as FetchUrlInput;
  const url = String(input.url ?? "");
  const maxChars = Math.min(Number(input.max_chars ?? 8000), 20000);

  if (!url.startsWith("http")) {
    return { markdown: `❌ Invalid URL: ${url}`, data: null };
  }

  try {
    const resp = await httpClient.get<string>(url, { responseType: "text" });
    const $ = cheerio.load(resp.data);

    // Remove noisy elements
    $("script, style, nav, header, footer, aside, .ad, .ads, .advertisement, .cookie-banner").remove();

    // Try to get main content area first
    const main =
      $("article").text() ||
      $("main").text() ||
      $('[role="main"]').text() ||
      $(".content, .article-body, .post-body").text() ||
      $("body").text();

    // Clean up whitespace
    const text = main
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .slice(0, maxChars);

    const title = $("title").text().trim() || url;
    const truncated = text.length >= maxChars;

    const markdown = [
      `# ${title}`,
      `**Source:** ${url}\n`,
      "---\n",
      text,
      truncated ? `\n_... [Truncated at ${maxChars} characters]_` : "",
    ].join("\n");

    return { markdown, data: { url, title, charCount: text.length } };
  } catch (e) {
    return {
      markdown: `❌ Failed to fetch URL: ${String(e)}`,
      data: null,
    };
  }
}
