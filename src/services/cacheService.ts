import NodeCache from "node-cache";
import { appConfig } from "../config.js";
import { logger } from "../utils/logger.js";

class CacheService {
  private readonly priceCache: NodeCache;
  private readonly fundamentalsCache: NodeCache;
  private readonly newsCache: NodeCache;
  private readonly corpActionsCache: NodeCache;

  constructor() {
    this.priceCache = new NodeCache({
      stdTTL: appConfig.cacheTtlPriceMinutes * 60,
      checkperiod: 60,
      useClones: false,
    });
    this.fundamentalsCache = new NodeCache({
      stdTTL: appConfig.cacheTtlFundamentalsHours * 3600,
      checkperiod: 300,
      useClones: false,
    });
    this.newsCache = new NodeCache({
      stdTTL: appConfig.cacheTtlNewsMinutes * 60,
      checkperiod: 60,
      useClones: false,
    });
    this.corpActionsCache = new NodeCache({
      stdTTL: appConfig.cacheTtlCorporateActionsMinutes * 60,
      checkperiod: 120,
      useClones: false,
    });
  }

  getPrice<T>(key: string): T | undefined {
    return this.priceCache.get<T>(key);
  }

  setPrice<T>(key: string, value: T): void {
    this.priceCache.set(key, value);
    logger.debug("cache_set", { store: "price", key });
  }

  getFundamentals<T>(key: string): T | undefined {
    return this.fundamentalsCache.get<T>(key);
  }

  setFundamentals<T>(key: string, value: T): void {
    this.fundamentalsCache.set(key, value);
    logger.debug("cache_set", { store: "fundamentals", key });
  }

  getNews<T>(key: string): T | undefined {
    return this.newsCache.get<T>(key);
  }

  setNews<T>(key: string, value: T): void {
    this.newsCache.set(key, value);
    logger.debug("cache_set", { store: "news", key });
  }

  getCorpActions<T>(key: string): T | undefined {
    return this.corpActionsCache.get<T>(key);
  }

  setCorpActions<T>(key: string, value: T): void {
    this.corpActionsCache.set(key, value);
    logger.debug("cache_set", { store: "corp_actions", key });
  }

  invalidatePrice(key: string): void {
    this.priceCache.del(key);
  }

  flushAll(): void {
    this.priceCache.flushAll();
    this.fundamentalsCache.flushAll();
    this.newsCache.flushAll();
    this.corpActionsCache.flushAll();
    logger.info("cache_flushed_all");
  }

  stats(): Record<string, NodeCache.Stats> {
    return {
      price: this.priceCache.getStats(),
      fundamentals: this.fundamentalsCache.getStats(),
      news: this.newsCache.getStats(),
      corpActions: this.corpActionsCache.getStats(),
    };
  }
}

export const cacheService = new CacheService();
