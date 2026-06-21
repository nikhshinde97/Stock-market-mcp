import https from "node:https";
import axios from "axios";
import axiosRetry from "axios-retry";
import { appConfig, isUrlAllowed } from "../config.js";
import { cacheService } from "./cacheService.js";
import { sanitiseExternalText, containsInjection } from "../utils/validators.js";
import { logApiCall, logError, logger } from "../utils/logger.js";
import type { CorporateAction } from "../types/stock.js";

const httpClient = axios.create({
  timeout: 10_000,
  httpsAgent: new https.Agent({ rejectUnauthorized: false }),
  headers: {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0",
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
    Referer: "https://www.nseindia.com",
  },
});
axiosRetry(httpClient, { retries: 2, retryDelay: (r) => r * 2000 });

export class CorporateActionsService {
  async getRecentAnnouncements(symbol: string): Promise<CorporateAction[]> {
    const cacheKey = `corp:${symbol}`;
    const cached = cacheService.getCorpActions<CorporateAction[]>(cacheKey);
    if (cached) return cached;

    // Strip exchange suffix for NSE queries
    const nseSymbol = symbol.replace(/\.(NS|BO)$/, "");
    const url = `${appConfig.nseBaseUrl}/api/corp-info?symbol=${encodeURIComponent(nseSymbol)}&market=equities`;

    if (!isUrlAllowed(appConfig.nseBaseUrl)) {
      logger.error("nse_url_not_allowlisted");
      return [];
    }

    try {
      await new Promise((r) => setTimeout(r, appConfig.nseRequestDelayMs));
      const start = Date.now();
      const resp = await httpClient.get(url);
      logApiCall("nse", `corp-info/${nseSymbol}`, Date.now() - start);

      const rows: Array<Record<string, unknown>> =
        resp.data?.corporate ?? resp.data?.data ?? [];

      const actions: CorporateAction[] = rows
        .slice(0, 20)
        .map((row): CorporateAction | null => {
          const rawDesc = String(row["subject"] ?? row["description"] ?? "");
          if (containsInjection(rawDesc)) {
            logger.warn("injection_in_corp_action", { rawDesc });
          }
          const sanitised = sanitiseExternalText(rawDesc, 200);
          const dateStr = String(row["exDate"] ?? row["bcStartDate"] ?? row["broadcastDate"] ?? "");
          const announceStr = String(row["bcStartDate"] ?? row["broadcastDate"] ?? dateStr);

          try {
            return {
              symbol,
              type: detectActionType(sanitised),
              description: sanitised,
              exDate: dateStr ? new Date(dateStr) : undefined,
              announceDate: new Date(announceStr || Date.now()),
              sanitizedDescription: sanitised,
            };
          } catch {
            return null;
          }
        })
        .filter((a): a is CorporateAction => a !== null);

      cacheService.setCorpActions(cacheKey, actions);
      return actions;
    } catch (err) {
      logError(`getRecentAnnouncements(${symbol})`, err);
      return [];
    }
  }

  hasGovernanceConcern(actions: CorporateAction[]): boolean {
    return actions.some(
      (a) =>
        a.sanitizedDescription.toLowerCase().includes("auditor") ||
        a.sanitizedDescription.toLowerCase().includes("sebi") ||
        a.sanitizedDescription.toLowerCase().includes("fraud") ||
        a.sanitizedDescription.toLowerCase().includes("probe") ||
        a.sanitizedDescription.toLowerCase().includes("penalty")
    );
  }

  hasManagementChange(actions: CorporateAction[]): boolean {
    return actions.some(
      (a) =>
        a.sanitizedDescription.toLowerCase().includes("ceo") ||
        a.sanitizedDescription.toLowerCase().includes("md ") ||
        a.sanitizedDescription.toLowerCase().includes("resignation") ||
        a.sanitizedDescription.toLowerCase().includes("appointed")
    );
  }
}

function detectActionType(desc: string): CorporateAction["type"] {
  const d = desc.toLowerCase();
  if (d.includes("dividend")) return "DIVIDEND";
  if (d.includes("bonus")) return "BONUS";
  if (d.includes("split")) return "SPLIT";
  if (d.includes("rights")) return "RIGHTS";
  if (d.includes("buyback")) return "BUYBACK";
  if (d.includes("merger") || d.includes("amalgam")) return "MERGER";
  if (d.includes("result") || d.includes("financial")) return "RESULTS";
  if (d.includes("board meeting") || d.includes("board of directors")) return "BOARD_MEETING";
  if (d.includes("agm") || d.includes("annual general")) return "AGM";
  return "OTHER";
}

export const corporateActionsService = new CorporateActionsService();
