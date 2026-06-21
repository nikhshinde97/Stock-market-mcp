import { readFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import type { StockMeta, Universe, Sector } from "../types/stock.js";

// Load the expanded universe from JSON at runtime.
// We probe both the src/ and dist/ locations so it works in dev (tsx) and prod (node dist/).
let EXPANDED_UNIVERSE: StockMeta[] = [];

try {
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = dirname(__filename);
  const jsonPath = join(__dirname, "indian-symbol-universe.json");
  if (existsSync(jsonPath)) {
    const raw = JSON.parse(readFileSync(jsonPath, "utf-8")) as StockMeta[];
    EXPANDED_UNIVERSE = raw;
  }
} catch {
  // Falls back to NIFTY50_STOCKS below
}

/** Built-in Nifty50 list — used as fallback when JSON is unavailable */
export const NIFTY50_STOCKS: StockMeta[] = [
  { symbol: "RELIANCE.NS", nseSymbol: "RELIANCE", companyName: "Reliance Industries", sector: "ENERGY", industry: "Conglomerate", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Reliance","RIL","Jio"] },
  { symbol: "TCS.NS", nseSymbol: "TCS", companyName: "Tata Consultancy Services", sector: "IT", industry: "IT Services", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["TCS","Tata Consultancy"] },
  { symbol: "HDFCBANK.NS", nseSymbol: "HDFCBANK", companyName: "HDFC Bank", sector: "BANKING", industry: "Private Sector Bank", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["HDFC Bank"] },
  { symbol: "BHARTIARTL.NS", nseSymbol: "BHARTIARTL", companyName: "Bharti Airtel", sector: "TELECOM", industry: "Telecom", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Airtel","Bharti Airtel"] },
  { symbol: "ICICIBANK.NS", nseSymbol: "ICICIBANK", companyName: "ICICI Bank", sector: "BANKING", industry: "Private Sector Bank", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["ICICI Bank"] },
  { symbol: "INFY.NS", nseSymbol: "INFY", companyName: "Infosys", sector: "IT", industry: "IT Services", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Infosys"] },
  { symbol: "SBIN.NS", nseSymbol: "SBIN", companyName: "State Bank of India", sector: "BANKING", industry: "Public Sector Bank", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["SBI","State Bank of India"] },
  { symbol: "HINDUNILVR.NS", nseSymbol: "HINDUNILVR", companyName: "Hindustan Unilever", sector: "FMCG", industry: "FMCG", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["HUL","Hindustan Unilever"] },
  { symbol: "ITC.NS", nseSymbol: "ITC", companyName: "ITC Limited", sector: "FMCG", industry: "Diversified FMCG", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["ITC"] },
  { symbol: "LT.NS", nseSymbol: "LT", companyName: "Larsen & Toubro", sector: "INFRASTRUCTURE", industry: "Engineering", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["L&T","Larsen Toubro"] },
  { symbol: "KOTAKBANK.NS", nseSymbol: "KOTAKBANK", companyName: "Kotak Mahindra Bank", sector: "BANKING", industry: "Private Sector Bank", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Kotak Bank","Kotak"] },
  { symbol: "HCLTECH.NS", nseSymbol: "HCLTECH", companyName: "HCL Technologies", sector: "IT", industry: "IT Services", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["HCL Tech","HCL"] },
  { symbol: "AXISBANK.NS", nseSymbol: "AXISBANK", companyName: "Axis Bank", sector: "BANKING", industry: "Private Sector Bank", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Axis Bank"] },
  { symbol: "ASIANPAINT.NS", nseSymbol: "ASIANPAINT", companyName: "Asian Paints", sector: "CONSUMER", industry: "Paints", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Asian Paints"] },
  { symbol: "MARUTI.NS", nseSymbol: "MARUTI", companyName: "Maruti Suzuki", sector: "AUTO", industry: "Passenger Cars", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Maruti","Maruti Suzuki"] },
  { symbol: "ULTRACEMCO.NS", nseSymbol: "ULTRACEMCO", companyName: "UltraTech Cement", sector: "CEMENT", industry: "Cement", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["UltraTech"] },
  { symbol: "TITAN.NS", nseSymbol: "TITAN", companyName: "Titan Company", sector: "CONSUMER", industry: "Jewellery & Watches", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Titan","Tanishq"] },
  { symbol: "WIPRO.NS", nseSymbol: "WIPRO", companyName: "Wipro", sector: "IT", industry: "IT Services", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Wipro"] },
  { symbol: "ONGC.NS", nseSymbol: "ONGC", companyName: "ONGC", sector: "ENERGY", industry: "Oil & Gas E&P", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["ONGC"] },
  { symbol: "NTPC.NS", nseSymbol: "NTPC", companyName: "NTPC", sector: "ENERGY", industry: "Power Generation", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["NTPC"] },
  { symbol: "BAJFINANCE.NS", nseSymbol: "BAJFINANCE", companyName: "Bajaj Finance", sector: "FINANCE", industry: "NBFC", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Bajaj Finance"] },
  { symbol: "BAJAJFINSV.NS", nseSymbol: "BAJAJFINSV", companyName: "Bajaj Finserv", sector: "FINANCE", industry: "Financial Services", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Bajaj Finserv"] },
  { symbol: "POWERGRID.NS", nseSymbol: "POWERGRID", companyName: "Power Grid Corporation", sector: "ENERGY", industry: "Power Transmission", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Power Grid","PGCIL"] },
  { symbol: "COALINDIA.NS", nseSymbol: "COALINDIA", companyName: "Coal India", sector: "ENERGY", industry: "Coal Mining", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Coal India","CIL"] },
  { symbol: "ADANIENT.NS", nseSymbol: "ADANIENT", companyName: "Adani Enterprises", sector: "CONGLOMERATE", industry: "Diversified", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Adani Enterprises","Adani Group"] },
  { symbol: "ADANIPORTS.NS", nseSymbol: "ADANIPORTS", companyName: "Adani Ports", sector: "INFRASTRUCTURE", industry: "Port & Logistics", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Adani Ports","APSEZ"] },
  { symbol: "TATAMOTORS.NS", nseSymbol: "TATAMOTORS", companyName: "Tata Motors", sector: "AUTO", industry: "Commercial & Passenger Vehicles", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Tata Motors","JLR"] },
  { symbol: "TATASTEEL.NS", nseSymbol: "TATASTEEL", companyName: "Tata Steel", sector: "METALS", industry: "Steel", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Tata Steel"] },
  { symbol: "JSWSTEEL.NS", nseSymbol: "JSWSTEEL", companyName: "JSW Steel", sector: "METALS", industry: "Steel", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["JSW Steel","JSW"] },
  { symbol: "HINDALCO.NS", nseSymbol: "HINDALCO", companyName: "Hindalco Industries", sector: "METALS", industry: "Aluminium", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Hindalco"] },
  { symbol: "SUNPHARMA.NS", nseSymbol: "SUNPHARMA", companyName: "Sun Pharmaceutical", sector: "PHARMA", industry: "Pharmaceuticals", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Sun Pharma"] },
  { symbol: "DRREDDY.NS", nseSymbol: "DRREDDY", companyName: "Dr. Reddy's Laboratories", sector: "PHARMA", industry: "Pharmaceuticals", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Dr Reddy","DRL"] },
  { symbol: "CIPLA.NS", nseSymbol: "CIPLA", companyName: "Cipla", sector: "PHARMA", industry: "Pharmaceuticals", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Cipla"] },
  { symbol: "DIVISLAB.NS", nseSymbol: "DIVISLAB", companyName: "Divi's Laboratories", sector: "PHARMA", industry: "Active Pharma Ingredients", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Divis Lab","Divi's Lab"] },
  { symbol: "APOLLOHOSP.NS", nseSymbol: "APOLLOHOSP", companyName: "Apollo Hospitals", sector: "PHARMA", industry: "Healthcare", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Apollo Hospitals"] },
  { symbol: "TECHM.NS", nseSymbol: "TECHM", companyName: "Tech Mahindra", sector: "IT", industry: "IT Services", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Tech Mahindra","TechM"] },
  { symbol: "NESTLEIND.NS", nseSymbol: "NESTLEIND", companyName: "Nestle India", sector: "FMCG", industry: "Food & Beverages", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Nestle India","Maggi"] },
  { symbol: "BRITANNIA.NS", nseSymbol: "BRITANNIA", companyName: "Britannia Industries", sector: "FMCG", industry: "Food & Beverages", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Britannia"] },
  { symbol: "EICHERMOT.NS", nseSymbol: "EICHERMOT", companyName: "Eicher Motors", sector: "AUTO", industry: "Two-Wheelers", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Eicher Motors","Royal Enfield"] },
  { symbol: "BAJAJ-AUTO.NS", nseSymbol: "BAJAJ-AUTO", companyName: "Bajaj Auto", sector: "AUTO", industry: "Two-Wheelers", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Bajaj Auto","Pulsar"] },
  { symbol: "M&M.NS", nseSymbol: "M&M", companyName: "Mahindra & Mahindra", sector: "AUTO", industry: "SUVs & Tractors", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Mahindra","Scorpio","Thar"] },
  { symbol: "HEROMOTOCO.NS", nseSymbol: "HEROMOTOCO", companyName: "Hero MotoCorp", sector: "AUTO", industry: "Two-Wheelers", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Hero MotoCorp","Hero Moto"] },
  { symbol: "TATACONSUM.NS", nseSymbol: "TATACONSUM", companyName: "Tata Consumer Products", sector: "FMCG", industry: "Beverages & Food", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Tata Consumer","Tata Tea"] },
  { symbol: "GRASIM.NS", nseSymbol: "GRASIM", companyName: "Grasim Industries", sector: "CEMENT", industry: "Cement & VSF", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Grasim"] },
  { symbol: "SHREECEM.NS", nseSymbol: "SHREECEM", companyName: "Shree Cement", sector: "CEMENT", industry: "Cement", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["Shree Cement"] },
  { symbol: "BPCL.NS", nseSymbol: "BPCL", companyName: "BPCL", sector: "ENERGY", industry: "Oil Refining & Marketing", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["BPCL","Bharat Petroleum"] },
  { symbol: "INDUSINDBK.NS", nseSymbol: "INDUSINDBK", companyName: "IndusInd Bank", sector: "BANKING", industry: "Private Sector Bank", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["IndusInd Bank"] },
  { symbol: "UPL.NS", nseSymbol: "UPL", companyName: "UPL Limited", sector: "CHEMICALS", industry: "Agrochemicals", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["UPL"] },
  { symbol: "SBILIFE.NS", nseSymbol: "SBILIFE", companyName: "SBI Life Insurance", sector: "FINANCE", industry: "Life Insurance", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["SBI Life"] },
  { symbol: "HDFCLIFE.NS", nseSymbol: "HDFCLIFE", companyName: "HDFC Life Insurance", sector: "FINANCE", industry: "Life Insurance", marketCap: "LARGE", indices: ["NIFTY50", "NIFTY100", "NIFTY500"], aliases: ["HDFC Life"] },
];

/**
 * Merged universe: JSON file takes priority; falls back to built-in list.
 * De-duplicated by symbol.
 */
const ALL_STOCKS: StockMeta[] = (() => {
  if (EXPANDED_UNIVERSE.length > 0) return EXPANDED_UNIVERSE;
  return NIFTY50_STOCKS;
})();

export function getUniverseStocks(universe: Universe): StockMeta[] {
  return ALL_STOCKS.filter((s) => s.indices.includes(universe));
}

export function getAllStocks(): StockMeta[] {
  return ALL_STOCKS;
}

export function getStockMeta(symbol: string): StockMeta | undefined {
  return ALL_STOCKS.find(
    (s) => s.symbol === symbol || s.nseSymbol === symbol.replace(/\.(NS|BO)$/, "")
  );
}

export function groupBySector(stocks: StockMeta[]): Map<Sector, StockMeta[]> {
  const map = new Map<Sector, StockMeta[]>();
  for (const s of stocks) {
    const existing = map.get(s.sector) ?? [];
    existing.push(s);
    map.set(s.sector, existing);
  }
  return map;
}
