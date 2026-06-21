import { FundamentalsService } from "../src/services/fundamentalsService.js";
import { mockFundamentals } from "./marketData.mock.js";

const service = new FundamentalsService();

describe("FundamentalsService.scoreFundamentals", () => {
  it("returns a score between 0 and 100", () => {
    const score = service.scoreFundamentals(mockFundamentals(), "IT");
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
  });

  it("gives higher score for strong fundamentals vs weak", () => {
    const strong = mockFundamentals(); // ROE=18, D/E=0.4, rev+12%, profit+15%
    const weak = {
      ...mockFundamentals(),
      roe: 4,
      debtToEquity: 2.5,
      revenueGrowthYoy: -5,
      profitGrowthYoy: -15,
    };
    expect(service.scoreFundamentals(strong, "IT")).toBeGreaterThan(
      service.scoreFundamentals(weak, "IT")
    );
  });

  it("penalises very high debt", () => {
    const highDebt = { ...mockFundamentals(), debtToEquity: 3.0 };
    const lowDebt = { ...mockFundamentals(), debtToEquity: 0.1 };
    expect(service.scoreFundamentals(highDebt, "IT")).toBeLessThan(
      service.scoreFundamentals(lowDebt, "IT")
    );
  });

  it("penalises high promoter pledge", () => {
    const highPledge = { ...mockFundamentals(), promoterPledge: 55 };
    const noPledge = { ...mockFundamentals(), promoterPledge: 0 };
    expect(service.scoreFundamentals(highPledge, "IT")).toBeLessThan(
      service.scoreFundamentals(noPledge, "IT")
    );
  });

  it("rewards high ROE", () => {
    const highRoe = { ...mockFundamentals(), roe: 25 };
    const lowRoe = { ...mockFundamentals(), roe: 4 };
    expect(service.scoreFundamentals(highRoe, "IT")).toBeGreaterThan(
      service.scoreFundamentals(lowRoe, "IT")
    );
  });
});

describe("FundamentalsService.scoreValuation", () => {
  it("returns a score between 0 and 100", () => {
    const score = service.scoreValuation(mockFundamentals(), "IT");
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
  });

  it("gives higher score for cheap valuation vs expensive", () => {
    // IT sector PE ~25. Stock at PE=15 should score better than PE=45.
    const cheap = { ...mockFundamentals(), peRatio: 15, sectorPe: 25 };
    const expensive = { ...mockFundamentals(), peRatio: 50, sectorPe: 25 };
    expect(service.scoreValuation(cheap, "IT")).toBeGreaterThan(
      service.scoreValuation(expensive, "IT")
    );
  });

  it("handles null PE ratio gracefully", () => {
    const noPe = { ...mockFundamentals(), peRatio: null };
    const score = service.scoreValuation(noPe, "IT");
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
  });
});
