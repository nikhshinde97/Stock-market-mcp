import { weightsForHorizon, confidenceBand, DEFAULT_WEIGHTS, INTRADAY_WEIGHTS, LONG_TERM_WEIGHTS } from "../src/types/scoring.js";

describe("weightsForHorizon", () => {
  it("returns intraday weights with high technical and news weight", () => {
    const w = weightsForHorizon("intraday");
    expect(w.technical).toBeGreaterThan(w.fundamental);
    expect(w.news).toBeGreaterThanOrEqual(20);
    expect(w).toEqual(INTRADAY_WEIGHTS);
  });

  it("returns long_term weights with high fundamental and valuation weight", () => {
    const w = weightsForHorizon("long_term");
    expect(w.fundamental).toBeGreaterThan(w.technical);
    expect(w.valuation).toBeGreaterThan(10);
    expect(w).toEqual(LONG_TERM_WEIGHTS);
  });

  it("returns default weights for swing", () => {
    expect(weightsForHorizon("swing")).toEqual(DEFAULT_WEIGHTS);
  });

  it("all weight sets have a risk penalty component", () => {
    (["intraday", "swing", "positional", "long_term"] as const).forEach((h) => {
      expect(weightsForHorizon(h).riskPenalty).toBeGreaterThan(0);
    });
  });
});

describe("confidenceBand", () => {
  it("STRONG_SIGNAL for score >= 80", () => {
    expect(confidenceBand(80)).toBe("STRONG_SIGNAL");
    expect(confidenceBand(95)).toBe("STRONG_SIGNAL");
  });

  it("MODERATE_SIGNAL for 60-79", () => {
    expect(confidenceBand(60)).toBe("MODERATE_SIGNAL");
    expect(confidenceBand(79)).toBe("MODERATE_SIGNAL");
  });

  it("MIXED_SIGNAL for 40-59", () => {
    expect(confidenceBand(40)).toBe("MIXED_SIGNAL");
    expect(confidenceBand(59)).toBe("MIXED_SIGNAL");
  });

  it("WEAK_SIGNAL for below 40", () => {
    expect(confidenceBand(0)).toBe("WEAK_SIGNAL");
    expect(confidenceBand(39)).toBe("WEAK_SIGNAL");
  });
});
