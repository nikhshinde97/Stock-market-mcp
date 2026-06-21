import { formatInTimeZone, toZonedTime } from "date-fns-tz";
import { isWeekend, parseISO, format } from "date-fns";
import type { MarketStatus } from "../types/stock.js";

export const IST_TZ = "Asia/Kolkata";

// NSE trading session times (IST)
const PRE_OPEN_START = { h: 9, m: 0 };
const MARKET_OPEN = { h: 9, m: 15 };
const MARKET_CLOSE = { h: 15, m: 30 };
const POST_CLOSE_END = { h: 16, m: 0 };

// Hardcoded NSE holidays for 2025 and 2026
const NSE_HOLIDAYS_2025 = new Set([
  "2025-02-26", // Mahashivratri
  "2025-03-14", // Holi
  "2025-04-14", // Dr. Ambedkar Jayanti
  "2025-04-18", // Good Friday
  "2025-05-01", // Maharashtra Day
  "2025-08-15", // Independence Day
  "2025-10-02", // Gandhi Jayanti
  "2025-10-20", // Diwali – Laxmi Pujan
  "2025-10-21", // Diwali – Balipratipada
  "2025-11-05", // Gurunanak Jayanti
  "2025-12-25", // Christmas
]);

const NSE_HOLIDAYS_2026 = new Set([
  "2026-01-26", // Republic Day
  "2026-03-20", // Holi
  "2026-04-03", // Good Friday
  "2026-04-14", // Dr. Ambedkar Jayanti
  "2026-04-30", // Maharashtra Day (observed)
  "2026-08-15", // Independence Day
  "2026-10-02", // Gandhi Jayanti
  "2026-11-25", // Gurunanak Jayanti
  "2026-12-25", // Christmas
]);

function isNseHoliday(dateStr: string): boolean {
  return NSE_HOLIDAYS_2025.has(dateStr) || NSE_HOLIDAYS_2026.has(dateStr);
}

export function nowInIST(): Date {
  return toZonedTime(new Date(), IST_TZ);
}

export function getMarketStatus(at?: Date): MarketStatus {
  const ist = at ? toZonedTime(at, IST_TZ) : nowInIST();
  const dateStr = format(ist, "yyyy-MM-dd");

  if (isWeekend(ist)) return "WEEKEND";
  if (isNseHoliday(dateStr)) return "HOLIDAY";

  const h = ist.getHours();
  const m = ist.getMinutes();
  const mins = h * 60 + m;

  const preOpenMins = PRE_OPEN_START.h * 60 + PRE_OPEN_START.m;
  const openMins = MARKET_OPEN.h * 60 + MARKET_OPEN.m;
  const closeMins = MARKET_CLOSE.h * 60 + MARKET_CLOSE.m;
  const postCloseMins = POST_CLOSE_END.h * 60 + POST_CLOSE_END.m;

  if (mins >= preOpenMins && mins < openMins) return "PRE_OPEN";
  if (mins >= openMins && mins <= closeMins) return "OPEN";
  if (mins > closeMins && mins <= postCloseMins) return "POST_CLOSE";
  return "CLOSED";
}

export function formatIST(date: Date, fmt = "yyyy-MM-dd HH:mm:ss"): string {
  return formatInTimeZone(date, IST_TZ, fmt);
}

export function todayIST(): string {
  return formatInTimeZone(new Date(), IST_TZ, "yyyy-MM-dd");
}

export function parseDate(dateStr?: string): string {
  if (!dateStr) return todayIST();
  parseISO(dateStr); // validates
  return dateStr;
}

export function periodStartDate(dateRange: "today" | "3d" | "7d" | "30d"): Date {
  const now = new Date();
  switch (dateRange) {
    case "today":
      return new Date(now.setHours(0, 0, 0, 0));
    case "3d":
      return new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
    case "7d":
      return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    case "30d":
      return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  }
}

export function formatDataFreshness(timestamp: Date): string {
  const diffMs = Date.now() - timestamp.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "< 1 minute ago";
  if (diffMin < 60) return `${diffMin} minute(s) ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr} hour(s) ago`;
}
