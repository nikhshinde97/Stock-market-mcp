import type { StockQuote, OHLCV, FundamentalData } from "../src/types/stock.js";

export function mockQuote(symbol: string, price = 1000, changePercent = 1.5): StockQuote {
  return {
    symbol,
    exchange: "NSE",
    companyName: `Test Company (${symbol})`,
    currentPrice: price,
    previousClose: price * (1 - changePercent / 100),
    change: price * (changePercent / 100),
    changePercent,
    dayHigh: price * 1.02,
    dayLow: price * 0.98,
    volume: 2_000_000,
    avgVolume: 1_500_000,
    fiftyTwoWeekHigh: price * 1.3,
    fiftyTwoWeekLow: price * 0.7,
    marketCap: price * 1_000_000_000,
    timestamp: new Date(),
    dataSource: "mock",
  };
}

export function mockOHLCV(days = 250, basePrice = 1000): OHLCV[] {
  const result: OHLCV[] = [];
  let price = basePrice;
  const now = Date.now();

  for (let i = days - 1; i >= 0; i--) {
    const drift = (Math.random() - 0.48) * 0.02;
    price = price * (1 + drift);
    const open = price * (1 + (Math.random() - 0.5) * 0.01);
    const high = Math.max(open, price) * (1 + Math.random() * 0.01);
    const low = Math.min(open, price) * (1 - Math.random() * 0.01);

    result.push({
      date: new Date(now - i * 24 * 60 * 60 * 1000),
      open,
      high,
      low,
      close: price,
      volume: 1_000_000 + Math.random() * 2_000_000,
    });
  }

  return result;
}

export function mockFundamentals(): FundamentalData {
  return {
    peRatio: 22,
    pbRatio: 3.2,
    roe: 18,
    roce: 20,
    debtToEquity: 0.4,
    revenueGrowthYoy: 12,
    profitGrowthYoy: 15,
    eps: 45,
    freeCashFlow: 5e9,
    promoterHolding: 68,
    promoterPledge: 0,
    fiiHolding: 22,
    diiHolding: 8,
    dividendYield: 1.2,
    bookValue: 312,
    enterpriseValue: 2e12,
    sectorPe: 20,
    dataSource: "mock",
    lastUpdated: new Date(),
  };
}
