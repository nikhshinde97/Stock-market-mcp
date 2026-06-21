export type Exchange = "NSE" | "BSE" | "BOTH";

export type Universe = "NIFTY50" | "NIFTY100" | "NIFTY500" | "NIFTY_SMALLCAP" | "CUSTOM";

export type TimeHorizon = "intraday" | "swing" | "positional" | "long_term";

export type RiskProfile = "conservative" | "balanced" | "aggressive";

export type TrendDirection = "BULLISH" | "BEARISH" | "SIDEWAYS" | "VOLATILE";

export type RecommendationLabel =
  | "WATCH"
  | "AVOID"
  | "RESEARCH_FURTHER"
  | "DATA_INSUFFICIENT";

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "VERY_HIGH";

export type SentimentLabel = "POSITIVE" | "NEGATIVE" | "NEUTRAL" | "UNCLEAR";

export type MarketStatus =
  | "PRE_OPEN"
  | "OPEN"
  | "POST_CLOSE"
  | "CLOSED"
  | "WEEKEND"
  | "HOLIDAY";

export interface OHLCV {
  date: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  adjClose?: number;
}

export interface StockQuote {
  symbol: string;
  exchange: Exchange;
  companyName: string;
  currentPrice: number;
  previousClose: number;
  change: number;
  changePercent: number;
  dayHigh: number;
  dayLow: number;
  volume: number;
  avgVolume: number;
  fiftyTwoWeekHigh: number;
  fiftyTwoWeekLow: number;
  marketCap?: number;
  timestamp: Date;
  dataSource: string;
}

export interface TechnicalIndicators {
  rsi14: number | null;
  macd: {
    macd: number;
    signal: number;
    histogram: number;
  } | null;
  sma20: number | null;
  sma50: number | null;
  sma100: number | null;
  sma200: number | null;
  bollingerBands: {
    upper: number;
    middle: number;
    lower: number;
  } | null;
  atr14: number | null;
  volumeRatio: number | null;
  trend: TrendDirection;
  supportLevel: number | null;
  resistanceLevel: number | null;
  relativeStrengthVsNifty: number | null;
  gapPercent: number | null;
}

export interface FundamentalData {
  peRatio: number | null;
  pbRatio: number | null;
  roe: number | null;
  roce: number | null;
  debtToEquity: number | null;
  revenueGrowthYoy: number | null;
  profitGrowthYoy: number | null;
  eps: number | null;
  freeCashFlow: number | null;
  promoterHolding: number | null;
  promoterPledge: number | null;
  fiiHolding: number | null;
  diiHolding: number | null;
  dividendYield: number | null;
  bookValue: number | null;
  enterpriseValue: number | null;
  sectorPe: number | null;
  dataSource: string;
  lastUpdated: Date;
}

export interface NewsArticle {
  title: string;
  description: string | null;
  url: string;
  source: string;
  publishedAt: Date;
  sentiment: SentimentLabel;
  sentimentScore: number;
  sanitizedTitle: string;
}

export interface CorporateAction {
  symbol: string;
  type:
    | "DIVIDEND"
    | "BONUS"
    | "SPLIT"
    | "RIGHTS"
    | "BUYBACK"
    | "MERGER"
    | "RESULTS"
    | "BOARD_MEETING"
    | "AGM"
    | "OTHER";
  description: string;
  exDate?: Date;
  recordDate?: Date;
  paymentDate?: Date;
  announceDate: Date;
  sanitizedDescription: string;
}

export interface IndexQuote {
  symbol: string;
  name: string;
  value: number;
  change: number;
  changePercent: number;
  timestamp: Date;
}

export interface SectorData {
  name: string;
  trend: TrendDirection;
  changePercent: number;
  topStocks: string[];
  weakStocks: string[];
  newsImpact: SentimentLabel;
  riskLevel: RiskLevel;
}

export interface MacroData {
  usdInr: number | null;
  crudeBrent: number | null;
  gold: number | null;
  usMarketTrend: TrendDirection | null;
  asianMarketTrend: TrendDirection | null;
  rbiPolicyNews: string | null;
  timestamp: Date;
}

export type Sector =
  | "IT"
  | "BANKING"
  | "ENERGY"
  | "FMCG"
  | "AUTO"
  | "PHARMA"
  | "METALS"
  | "CEMENT"
  | "FINANCE"
  | "TELECOM"
  | "INFRASTRUCTURE"
  | "CHEMICALS"
  | "REALTY"
  | "CONSUMER"
  | "CONGLOMERATE"
  | "OTHER";

export interface StockMeta {
  symbol: string;
  nseSymbol: string;
  companyName: string;
  sector: Sector;
  industry: string;
  marketCap: "LARGE" | "MID" | "SMALL" | "MICRO";
  indices: Universe[];
  /** Common aliases used for news-headline matching (company short names, abbreviations, brand names) */
  aliases?: string[];
}
