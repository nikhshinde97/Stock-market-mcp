import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { zodToJsonSchema } from "zod-to-json-schema";
import { z } from "zod";

import {
  AnalyzeStockInputSchema,
  DailyReportInputSchema,
  CompareStocksInputSchema,
  FindWatchlistInputSchema,
  FindAvoidListInputSchema,
  SectorSentimentInputSchema,
  RiskReportInputSchema,
  NewsImpactInputSchema,
  AnalyzeExternalMarketNewsInputSchema,
} from "./utils/validators.js";

import { analyzeStock } from "./tools/analyzeStock.js";
import { getDailyMarketReport } from "./tools/dailyMarketReport.js";
import { compareStocks } from "./tools/compareStocks.js";
import { findTodayWatchlist } from "./tools/findWatchlist.js";
import { findStocksToAvoid } from "./tools/findAvoidList.js";
import { getSectorSentiment } from "./tools/sectorSentiment.js";
import { getRiskReport } from "./tools/riskReport.js";
import { getNewsImpact } from "./tools/newsImpact.js";
import { analyzeExternalMarketNews } from "./tools/analyzeExternalMarketNews.js";
import { webSearch, searchNews, fetchUrl } from "./tools/webSearch.js";
import { analyzeEtf, AnalyzeEtfInputSchema } from "./tools/analyzeEtf.js";
import { generateHtmlReport, HtmlReportInputSchema } from "./tools/htmlReport.js";
import { getOptionChain } from "./tools/optionChain.js";
import { logger, logError, logToolCall } from "./utils/logger.js";
import { DISCLAIMER } from "./types/report.js";

// Strip the top-level $schema property that zodToJsonSchema adds by default.
// Some MCP clients reject inputSchema objects that include $schema.
function toInputSchema(schema: z.ZodTypeAny): Tool["inputSchema"] {
  const full = zodToJsonSchema(schema) as Record<string, unknown>;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { $schema: _removed, ...rest } = full;
  return rest as Tool["inputSchema"];
}

const TOOLS: Tool[] = [
  {
    name: "get_daily_market_report",
    description:
      "Generate a comprehensive daily Indian equity market research report. Covers Nifty/Sensex/BankNifty trends, sector strength, FII/DII cues, macro data, watchlist candidates, stocks to be careful with, and key news. Returns structured data and a readable markdown report. NOT financial advice.",
    inputSchema: toInputSchema(DailyReportInputSchema),
  },
  {
    name: "analyze_stock",
    description:
      "Deep-dive research analysis for a single Indian stock. Returns technical indicators (RSI, MACD, SMAs, volume), fundamentals (PE, PB, ROE, debt), news sentiment, corporate governance checks, risk score, red flags, and a research label (WATCH/AVOID/RESEARCH_FURTHER/DATA_INSUFFICIENT). NOT financial advice.",
    inputSchema: toInputSchema(AnalyzeStockInputSchema),
  },
  {
    name: "compare_stocks",
    description:
      "Compare 2-10 Indian stocks across fundamentals, valuation, technicals, news sentiment, liquidity, governance, and risk. Returns a ranked table. NOT financial advice.",
    inputSchema: toInputSchema(CompareStocksInputSchema),
  },
  {
    name: "find_today_watchlist",
    description:
      "Find Indian stocks worth researching today from a given universe (Nifty50/100/500), filtered by risk profile. Labels are WATCH/RESEARCH_FURTHER/SPECULATIVE only. NOT financial advice.",
    inputSchema: toInputSchema(FindWatchlistInputSchema),
  },
  {
    name: "find_stocks_to_avoid",
    description:
      "Find Indian stocks with high-risk setups today — bad news, weak results, high debt, promoter pledge, poor technicals, governance concerns, or very expensive valuations. NOT financial advice.",
    inputSchema: toInputSchema(FindAvoidListInputSchema),
  },
  {
    name: "get_sector_sentiment",
    description:
      "Get current sector-level sentiment for Indian equity market. Returns trend, average change, top/weak stocks, news impact, and risk level for each sector. NOT financial advice.",
    inputSchema: toInputSchema(SectorSentimentInputSchema),
  },
  {
    name: "get_risk_report",
    description:
      "Generate a detailed risk report for a single Indian stock covering debt, valuation, volatility, liquidity, governance, promoter pledge, earnings, sector, and news risks. Returns risk scores and red flags. NOT financial advice.",
    inputSchema: toInputSchema(RiskReportInputSchema),
  },
  {
    name: "get_news_impact",
    description:
      "Fetch and analyse recent news for an Indian stock, sector, or the overall market. Classifies each article as POSITIVE/NEGATIVE/NEUTRAL/UNCLEAR and provides an aggregate sentiment summary. NOT financial advice.",
    inputSchema: toInputSchema(NewsImpactInputSchema),
  },
  {
    name: "analyze_external_market_news",
    description:
      "Extract NSE stock mentions from external news headlines (e.g. from the web-search MCP) and run a quick risk + technical check on each identified stock. Returns stocks bucketed as NEWS_CATALYST_WATCH / RESEARCH_FURTHER / AVOID_FOR_NOW / DATA_INSUFFICIENT. Use this to bridge web-search results with stock analysis. NOT financial advice.",
    inputSchema: toInputSchema(AnalyzeExternalMarketNewsInputSchema),
  },
  {
    name: "get_option_chain",
    description:
      "Fetch live Nifty 50 option chain data from NSE. Returns: PCR (Put-Call Ratio) with BULLISH/NEUTRAL/BEARISH bias, Max Pain strike, top 5 Call OI strikes (KEY RESISTANCE levels), top 5 Put OI strikes (KEY SUPPORT levels), and all expiry dates. Works on home networks; shows 'unavailable' on corporate networks (NSE blocked by Cloudflare — fail-open). NOT financial advice.",
    inputSchema: { type: "object" as const, properties: {}, additionalProperties: false },
  },
  {
    name: "generate_html_report",
    description:
      "Convert the daily equity research brief into a beautiful styled HTML file and save it to C:\\shareMarket\\reports\\YYYY-MM-DD.html. Opens in any browser. Color-coded: green = WATCH/STRONG, red = AVOID/BEARISH, yellow = caution. Call this at the end of every daily brief to save a permanent copy.",
    inputSchema: toInputSchema(HtmlReportInputSchema),
  },
  {
    name: "analyze_etf",
    description:
      "Analyse Indian ETFs (NIFTYBEES, SILVERBEES, GOLDBEES, BANKBEES, ITBEES, MON100, etc.) using price and technical signals only. ETFs have no PE/ROE/fundamentals — this tool is purpose-built for ETF analysis. Shows underlying index/commodity price, premium/discount to NAV, RSI, MACD, trend, support/resistance, and what drives the ETF. NOT financial advice.",
    inputSchema: toInputSchema(AnalyzeEtfInputSchema),
  },
  {
    name: "web_search",
    description:
      "Search the web using DuckDuckGo. Falls back to Indian financial RSS feeds (ET Markets, LiveMint, NDTV Profit) when DuckDuckGo is rate-limited or blocked on corporate networks. Returns concise, relevant results.",
    inputSchema: {
      type: "object" as const,
      properties: {
        query: { type: "string", description: "Search query" },
        max_results: { type: "number", description: "Max results (default 5, max 10)", default: 5 },
      },
      required: ["query"],
    },
  },
  {
    name: "search_news",
    description:
      "Search for recent news articles. Uses DuckDuckGo news; falls back to live Indian financial RSS feeds (ET Markets, ET Stocks, LiveMint, NDTV Profit) when DuckDuckGo is rate-limited. Always returns results on corporate networks via RSS.",
    inputSchema: {
      type: "object" as const,
      properties: {
        query: { type: "string", description: "News search query" },
        max_results: { type: "number", description: "Max results (default 5, max 10)", default: 5 },
      },
      required: ["query"],
    },
  },
  {
    name: "fetch_url",
    description:
      "Fetch and extract the main readable content from any URL. Strips ads, navigation, and boilerplate. Returns clean article text. Useful for reading full news articles found via search_news.",
    inputSchema: {
      type: "object" as const,
      properties: {
        url: { type: "string", description: "URL to fetch content from" },
        max_chars: { type: "number", description: "Maximum characters to return (default 8000)", default: 8000 },
      },
      required: ["url"],
    },
  },
];

type ToolHandler = (args: unknown) => Promise<{ markdown: string; data: unknown }>;

const TOOL_HANDLERS: Record<string, ToolHandler> = {
  get_daily_market_report: getDailyMarketReport,
  analyze_stock: analyzeStock,
  compare_stocks: compareStocks,
  find_today_watchlist: findTodayWatchlist,
  find_stocks_to_avoid: findStocksToAvoid,
  get_sector_sentiment: getSectorSentiment,
  get_risk_report: getRiskReport,
  get_news_impact: getNewsImpact,
  analyze_external_market_news: analyzeExternalMarketNews,
  get_option_chain: getOptionChain,
  generate_html_report: generateHtmlReport,
  analyze_etf: analyzeEtf,
  web_search: webSearch,
  search_news: searchNews,
  fetch_url: fetchUrl,
};

export function createServer(): Server {
  const server = new Server(
    {
      name: "indian-market-mcp",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return { tools: TOOLS };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    const handler = TOOL_HANDLERS[name];
    if (!handler) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Unknown tool: "${name}". Available tools: ${Object.keys(TOOL_HANDLERS).join(", ")}`,
          },
        ],
        isError: true,
      };
    }

    logToolCall(name, args as Record<string, unknown>);

    try {
      const result = await handler(args ?? {});
      return {
        content: [
          {
            type: "text" as const,
            text: result.markdown,
          },
        ],
      };
    } catch (err) {
      logError(`tool_handler:${name}`, err);

      const isZodError =
        err instanceof Error && err.name === "ZodError";
      const userMessage = isZodError
        ? `Invalid input: ${err.message}\n\n> ⚠️ ${DISCLAIMER}`
        : `An error occurred while processing your request. Please check the logs.\n\n> ⚠️ ${DISCLAIMER}`;

      return {
        content: [
          {
            type: "text" as const,
            text: userMessage,
          },
        ],
        isError: true,
      };
    }
  });

  return server;
}
