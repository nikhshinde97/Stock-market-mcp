import { config as loadDotenv } from "dotenv";
import { z } from "zod";

loadDotenv();

const ConfigSchema = z.object({
  transport: z.enum(["stdio", "http"]).default("stdio"),
  httpPort: z.coerce.number().int().min(1024).max(65535).default(3000),
  httpHost: z.string().default("127.0.0.1"),

  marketDataProvider: z.enum(["yahoo", "mock"]).default("yahoo"),

  newsProvider: z.enum(["marketaux", "newsapi"]).default("marketaux"),
  marketauxApiToken: z.string().optional(),
  marketauxBaseUrl: z.string().url().default("https://api.marketaux.com/v1"),
  newsApiKey: z.string().optional(),
  newsApiBaseUrl: z.string().url().default("https://newsapi.org/v2"),

  nseBaseUrl: z.string().url().default("https://www.nseindia.com"),
  nseRequestDelayMs: z.coerce.number().int().min(500).default(1500),

  cacheTtlPriceMinutes: z.coerce.number().int().min(1).default(5),
  cacheTtlFundamentalsHours: z.coerce.number().int().min(1).default(12),
  cacheTtlNewsMinutes: z.coerce.number().int().min(1).default(20),
  cacheTtlCorporateActionsMinutes: z.coerce.number().int().min(1).default(30),

  rateLimitRequestsPerMinute: z.coerce.number().int().min(1).default(30),
  rateLimitYahooDelayMs: z.coerce.number().int().min(100).default(200),

  logLevel: z.enum(["error", "warn", "info", "debug"]).default("info"),
  logFile: z.string().default("logs/mcp-server.log"),

  allowedDataProviderUrls: z
    .string()
    .default(
      "https://query1.finance.yahoo.com,https://query2.finance.yahoo.com,https://newsapi.org,https://www.nseindia.com"
    )
    .transform((v) => v.split(",").map((u) => u.trim())),

  sebiRegisteredAdviser: z
    .string()
    .default("false")
    .transform((v) => v === "true"),

  holidayCalendarPath: z.string().optional(),

  nodeEnv: z.enum(["development", "production", "test"]).default("production"),

  /** Rotation & diversity settings */
  maxScanStocks: z.coerce.number().int().min(10).max(100).default(35),
  sectorMaxPerBatch: z.coerce.number().int().min(1).max(10).default(4),

  /** Scan history — reduces stock repetition across days */
  enableScanHistory: z
    .string()
    .default("true")
    .transform((v) => v !== "false"),
  excludeRecentlyShownDays: z.coerce.number().int().min(0).max(30).default(5),
});

type AppConfig = z.infer<typeof ConfigSchema>;

function parseConfig(): AppConfig {
  const result = ConfigSchema.safeParse({
    transport: process.env["TRANSPORT"],
    httpPort: process.env["HTTP_PORT"],
    httpHost: process.env["HTTP_HOST"],
    marketDataProvider: process.env["MARKET_DATA_PROVIDER"],
    newsProvider: process.env["NEWS_PROVIDER"],
    marketauxApiToken: process.env["MARKETAUX_API_TOKEN"],
    marketauxBaseUrl: process.env["MARKETAUX_BASE_URL"],
    newsApiKey: process.env["NEWS_API_KEY"],
    newsApiBaseUrl: process.env["NEWS_API_BASE_URL"],
    nseBaseUrl: process.env["NSE_BASE_URL"],
    nseRequestDelayMs: process.env["NSE_REQUEST_DELAY_MS"],
    cacheTtlPriceMinutes: process.env["CACHE_TTL_PRICE_MINUTES"],
    cacheTtlFundamentalsHours: process.env["CACHE_TTL_FUNDAMENTALS_HOURS"],
    cacheTtlNewsMinutes: process.env["CACHE_TTL_NEWS_MINUTES"],
    cacheTtlCorporateActionsMinutes: process.env["CACHE_TTL_CORPORATE_ACTIONS_MINUTES"],
    rateLimitRequestsPerMinute: process.env["RATE_LIMIT_REQUESTS_PER_MINUTE"],
    rateLimitYahooDelayMs: process.env["RATE_LIMIT_YAHOO_DELAY_MS"],
    logLevel: process.env["LOG_LEVEL"],
    logFile: process.env["LOG_FILE"],
    allowedDataProviderUrls: process.env["ALLOWED_DATA_PROVIDER_URLS"],
    sebiRegisteredAdviser: process.env["SEBI_REGISTERED_ADVISER"],
    holidayCalendarPath: process.env["HOLIDAY_CALENDAR_PATH"],
    nodeEnv: process.env["NODE_ENV"],
    maxScanStocks: process.env["MAX_SCAN_STOCKS"],
    sectorMaxPerBatch: process.env["SECTOR_MAX_PER_BATCH"],
    enableScanHistory: process.env["ENABLE_SCAN_HISTORY"],
    excludeRecentlyShownDays: process.env["EXCLUDE_RECENTLY_SHOWN_DAYS"],
  });

  if (!result.success) {
    const errors = result.error.flatten().fieldErrors;
    throw new Error(`Configuration error: ${JSON.stringify(errors, null, 2)}`);
  }

  return result.data;
}

export const appConfig = parseConfig();

export function isUrlAllowed(url: string): boolean {
  return appConfig.allowedDataProviderUrls.some((allowed) =>
    url.startsWith(allowed)
  );
}
