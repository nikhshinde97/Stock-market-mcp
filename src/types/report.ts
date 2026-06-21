import type {
  RecommendationLabel,
  RiskLevel,
  TrendDirection,
  SentimentLabel,
  TimeHorizon,
  RiskProfile,
  Universe,
  SectorData,
  IndexQuote,
  MacroData,
} from "./stock.js";
import type { ComponentScores, RedFlag, RiskBreakdown } from "./scoring.js";

export const DISCLAIMER =
  "This is not financial advice. This is research support based on available public data. Please consult a SEBI-registered investment adviser before making investment decisions.";

export interface StockAnalysis {
  symbol: string;
  companyName: string;
  currentPrice: number;
  change: number;
  changePercent: number;
  recommendationLabel: RecommendationLabel;
  confidenceScore: number;
  riskScore: number;
  riskLevel: RiskLevel;
  timeHorizon: TimeHorizon;
  technicalSummary: {
    trend: TrendDirection;
    rsi14: number | null;
    macdSignal: "BULLISH" | "BEARISH" | "NEUTRAL" | null;
    priceVsSma200: "ABOVE" | "BELOW" | null;
    priceVsSma50: "ABOVE" | "BELOW" | null;
    volumeSignal: "HIGH" | "AVERAGE" | "LOW" | null;
    supportLevel: number | null;
    resistanceLevel: number | null;
    notes: string;
  };
  fundamentalSummary: {
    peRatio: number | null;
    pbRatio: number | null;
    roe: number | null;
    debtToEquity: number | null;
    revenueGrowthYoy: number | null;
    profitGrowthYoy: number | null;
    promoterHolding: number | null;
    promoterPledge: number | null;
    notes: string;
  };
  newsSummary: {
    recentHeadlines: string[];
    sentiment: SentimentLabel;
    keyEvents: string[];
  };
  corporateGovernanceChecks: {
    promoterPledgeHigh: boolean;
    auditConcerns: boolean;
    regulatoryAction: boolean;
    managementChange: boolean;
    notes: string;
  };
  componentScores: ComponentScores;
  redFlags: RedFlag[];
  positiveTriggers: string[];
  negativeTriggers: string[];
  finalResearchView: string;
  dataTimestamp: Date;
  dataSource: string;
}

export interface WatchlistEntry {
  symbol: string;
  companyName: string;
  currentPrice: number;
  changePercent: number;
  label: "Strong watchlist candidate" | "Moderate watchlist candidate" | "Speculative/high-risk candidate" | "Needs confirmation";
  confidenceScore: number;
  riskLevel: RiskLevel;
  primaryReason: string;
  technicalNote: string;
  fundamentalNote: string;
  newsNote: string;
  redFlags: RedFlag[];
  /** Average daily traded value in ₹ crore (avgVolume × price / 1 crore). */
  advCrore?: number;
  /** Maximum safe single-day position size = 10% of ADV. */
  maxSafePositionCr?: number;
  /** ADV liquidity tier for position sizing guidance. */
  advTier?: "HIGHLY_LIQUID" | "LIQUID" | "MODERATE" | "SMALL_CAP" | "MICROCAP" | "ILLIQUID" | "UNKNOWN";
  /** Event flags populated by fnoService / resultCalendarService. */
  eventFlags?: {
    fnoban: boolean;
    resultsToday: boolean;
    resultsTomorrow: boolean;
  };
}

export interface AvoidEntry {
  symbol: string;
  companyName: string;
  currentPrice: number;
  changePercent: number;
  riskLevel: RiskLevel;
  reasons: string[];
  redFlags: RedFlag[];
  caution: string;
}

export interface DailyMarketReport {
  date: string;
  dataTimestamp: Date;
  marketStatus: string;
  universe: Universe;
  riskProfile: RiskProfile;
  timeHorizon: TimeHorizon;

  marketOverview: {
    nifty50: IndexQuote | null;
    sensex: IndexQuote | null;
    bankNifty: IndexQuote | null;
    niftyIT: IndexQuote | null;
    marketBreadth: {
      advances: number;
      declines: number;
      unchanged: number;
      ratio: number;
    } | null;
    volatilityIndex: number | null;
    trend: TrendDirection;
  };

  globalCues: MacroData;

  fiiDiiActivity: {
    fiiNetBuy: number | null;
    diiNetBuy: number | null;
    date: string;
    notes: string;
  } | null;

  sectorSummary: SectorData[];

  watchlistCandidates: WatchlistEntry[];
  stocksToAvoid: AvoidEntry[];

  keyNewsItems: Array<{
    headline: string;
    impact: SentimentLabel;
    affectedSectors: string[];
    summary: string;
  }>;

  keyMacroRisks: string[];

  disclaimer: string;
}

export interface ComparisonResult {
  symbols: string[];
  timeHorizon: TimeHorizon;
  rankings: Array<{
    rank: number;
    symbol: string;
    companyName: string;
    overallScore: number;
    fundamentalRank: number;
    technicalRank: number;
    valuationRank: number;
    riskRank: number;
    liquidityRank: number;
    governanceRank: number;
    newsRank: number;
    summary: string;
    label: RecommendationLabel;
  }>;
  comparisonTable: string;
  disclaimer: string;
}

export interface SectorSentimentReport {
  date: string;
  sectors: SectorData[];
  strongSectors: string[];
  weakSectors: string[];
  disclaimer: string;
}

export interface RiskReport {
  symbol: string;
  companyName: string;
  riskBreakdown: RiskBreakdown;
  detailedFindings: string;
  disclaimer: string;
}

export interface NewsImpactReport {
  symbol?: string;
  sector?: string;
  dateRange: string;
  articles: Array<{
    headline: string;
    source: string;
    publishedAt: string;
    sentiment: SentimentLabel;
    sentimentScore: number;
    impactExplanation: string;
  }>;
  aggregateSentiment: SentimentLabel;
  overallSummary: string;
  disclaimer: string;
}
