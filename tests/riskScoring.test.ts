import { RiskScoringService } from "../src/services/riskScoringService.js";
import type { FundamentalData } from "../src/types/stock.js";

const service = new RiskScoringService();

function makeFund(overrides: Partial<FundamentalData> = {}): FundamentalData {
  return {
    peRatio: 20,
    pbRatio: 2,
    roe: 15,
    roce: null,
    debtToEquity: 0.5,
    revenueGrowthYoy: 10,
    profitGrowthYoy: 10,
    eps: 10,
    freeCashFlow: 1e9,
    promoterHolding: 60,
    promoterPledge: 5,
    fiiHolding: 20,
    diiHolding: null,
    dividendYield: 1.5,
    bookValue: 200,
    enterpriseValue: null,
    sectorPe: 20,
    dataSource: "test",
    lastUpdated: new Date(),
    ...overrides,
  };
}

describe("RiskScoringService.computeRisk", () => {
  it("returns LOW risk for clean stock", () => {
    const result = service.computeRisk(makeFund(), null, [], [], 500, 2_000_000);
    expect(result.riskLevel).toBe("LOW");
    expect(result.redFlags.length).toBe(0);
  });

  it("flags HIGH debt correctly", () => {
    const result = service.computeRisk(makeFund({ debtToEquity: 3.5 }), null, [], [], 500, 2_000_000);
    const debtFlag = result.redFlags.find((f) => f.category === "Debt");
    expect(debtFlag).toBeDefined();
    expect(debtFlag?.severity).toBe("HIGH");
    expect(result.debtRisk).toBeGreaterThan(80);
  });

  it("flags high promoter pledge", () => {
    const result = service.computeRisk(makeFund({ promoterPledge: 55 }), null, [], [], 500, 2_000_000);
    const pledgeFlag = result.redFlags.find((f) => f.category === "Promoter");
    expect(pledgeFlag).toBeDefined();
    expect(pledgeFlag?.severity).toBe("CRITICAL");
    expect(result.promoterPledgeRisk).toBeGreaterThan(80);
  });

  it("flags very low liquidity", () => {
    const result = service.computeRisk(makeFund(), null, [], [], 50, 30_000);
    const liquidityFlag = result.redFlags.find((f) => f.category === "Liquidity");
    expect(liquidityFlag).toBeDefined();
    expect(result.liquidityRisk).toBeGreaterThan(70);
  });

  it("flags declining profit", () => {
    const result = service.computeRisk(makeFund({ profitGrowthYoy: -25 }), null, [], [], 500, 2_000_000);
    const earningsFlag = result.redFlags.find((f) => f.category === "Earnings");
    expect(earningsFlag).toBeDefined();
    expect(result.earningsRisk).toBeGreaterThan(70);
  });

  it("overallRiskScore is within 0-100", () => {
    const result = service.computeRisk(
      makeFund({ debtToEquity: 4, promoterPledge: 60, profitGrowthYoy: -30 }),
      null,
      [],
      [],
      10,
      20_000
    );
    expect(result.overallRiskScore).toBeGreaterThanOrEqual(0);
    expect(result.overallRiskScore).toBeLessThanOrEqual(100);
  });
});
