import type { RiskLevel, TimeHorizon } from "./stock.js";

export interface ScoreWeights {
  technical: number;
  fundamental: number;
  news: number;
  sector: number;
  valuation: number;
  riskPenalty: number;
}

export const DEFAULT_WEIGHTS: ScoreWeights = {
  technical: 25,
  fundamental: 25,
  news: 20,
  sector: 10,
  valuation: 10,
  riskPenalty: 10,
};

export const INTRADAY_WEIGHTS: ScoreWeights = {
  technical: 40,
  fundamental: 5,
  news: 30,
  sector: 15,
  valuation: 0,
  riskPenalty: 10,
};

export const LONG_TERM_WEIGHTS: ScoreWeights = {
  technical: 15,
  fundamental: 35,
  news: 10,
  sector: 10,
  valuation: 20,
  riskPenalty: 10,
};

export function weightsForHorizon(horizon: TimeHorizon): ScoreWeights {
  switch (horizon) {
    case "intraday":
      return INTRADAY_WEIGHTS;
    case "swing":
      return DEFAULT_WEIGHTS;
    case "positional":
      return { ...DEFAULT_WEIGHTS, technical: 30, fundamental: 30, valuation: 5, riskPenalty: 10 };
    case "long_term":
      return LONG_TERM_WEIGHTS;
  }
}

export interface ComponentScores {
  technicalScore: number;
  fundamentalScore: number;
  newsScore: number;
  sectorScore: number;
  valuationScore: number;
  riskPenalty: number;
  totalScore: number;
}

export interface RedFlag {
  category: string;
  description: string;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
}

export interface RiskBreakdown {
  debtRisk: number;
  valuationRisk: number;
  volatilityRisk: number;
  liquidityRisk: number;
  governanceRisk: number;
  promoterPledgeRisk: number;
  earningsRisk: number;
  sectorRisk: number;
  newsRisk: number;
  overallRiskScore: number;
  riskLevel: RiskLevel;
  redFlags: RedFlag[];
}

export type ConfidenceBand =
  | "STRONG_SIGNAL"
  | "MODERATE_SIGNAL"
  | "MIXED_SIGNAL"
  | "WEAK_SIGNAL";

export function confidenceBand(score: number): ConfidenceBand {
  if (score >= 80) return "STRONG_SIGNAL";
  if (score >= 60) return "MODERATE_SIGNAL";
  if (score >= 40) return "MIXED_SIGNAL";
  return "WEAK_SIGNAL";
}
