/**
 * @fileoverview Service for interacting with Warframe Market API
 * @module services/MarketService
 * 
 * Single Responsibility: Handle all Warframe Market item data operations
 * 
 * Dependency Inversion: Depends on IHttpClient abstraction, not concrete implementation.
 * This allows the service to work with both axios (HttpService) and undici (UndiciHttpService).
 * 
 * This service provides methods for:
 * - Fetching item listings
 * - Getting item prices and statistics
 * - Processing items for display
 */

import { API_URLS, PRICE_CONFIG } from '../constants';
import { sleep } from '../Express/config';
import { IHttpClient } from '../interfaces/http.interface';
import { OrderCalculator, ITopOrder } from './OrderCalculator';
import { StatisticsCalculator, IStatisticsDataPoint } from './StatisticsCalculator';
import { buildModFlipData, buildRankPriceData, IModFlipData, IRankPriceData } from './ModFlipCalculator';
import { buildAyatanPriceData, IAyatanPriceData } from './AyatanPriceCalculator';
import { statisticsMaxAgeMs, type StatisticsStore } from './StatisticsStore';
import { rarityTier, isEndoRankableMod } from './EndoCost';
import { WarframeItemsResponse } from "./WarframeItems.interface";

// Debug mode - set DEBUG=true or DEBUG=warframe:* for verbose logging
import { DEBUG } from '../debug';

/** Max backoff retries for a rate-limited price fetch before giving up on an item */
const PRICE_ERROR_MAX_RETRIES = 6;
/** Inactivity limit for one v1 statistics request (see getItemStatistics). */
const STATISTICS_TIMEOUT_MS = 20_000;

/**
 * Configuration for price calculation
 */
export type PriceCalculationConfig = {
  /** Number of top orders to include in average calculation */
  topOrdersCount: number;
  /** Required user status for order consideration */
  requiredStatus: 'ingame' | 'online' | 'offline';
  /** Minimum delay before fetching orders (default: 500) */
  ordersMinDelay?: number;
  /** Maximum delay before fetching orders (default: 2000) */
  ordersMaxDelay?: number;
  /** Minimum delay before fetching stats (default: 500 - the documented anti-bot floor) */
  statsMinDelay?: number;
  /** Maximum delay before fetching stats (default: 1000) */
  statsMaxDelay?: number;
  /**
   * Call the v1 `/items/{slug}/statistics` endpoint. Some egress IPs receive
   * `403 Deprecated`, while the verified fixed proxy returns current data.
   * Enable WFM_V1_STATS=true after checking the chosen egress; otherwise prices
   * come from v2 orders and the stored volume / avg_price are carried forward.
   */
  fetchStatistics?: boolean;
  /** Where the last statistics are kept between refreshes; without it each refresh asks for them. */
  statisticsStore?: StatisticsStore;
};

/**
 * Default price calculation configuration
 */
const DEFAULT_PRICE_CONFIG: PriceCalculationConfig = {
  topOrdersCount: PRICE_CONFIG.TOP_ORDERS_COUNT,
  requiredStatus: PRICE_CONFIG.REQUIRED_STATUS as 'ingame',
  ordersMinDelay: 500,
  ordersMaxDelay: 2000,
  // Was 300ms - below the documented "minimum 500ms between requests" anti-bot floor.
  statsMinDelay: 500,
  statsMaxDelay: 1000,
  fetchStatistics: process.env.WFM_V1_STATS === 'true'
};

/**
 * Service for fetching and processing Warframe Market data
 * 
 * Works with any IHttpClient implementation (axios, undici, etc.)
 * 
 * @example
 * ```typescript
 * // With axios-based HttpService
 * const marketService = new MarketService(httpService);
 * 
 * // With undici-based UndiciHttpService
 * const marketService = new MarketService(undiciService);
 * 
 * // Same API regardless of HTTP client
 * const items = await marketService.getAllItems();
 * const price = await marketService.getItemPrices(item);
 * ```
 */
export class MarketService {
  /** Price calculation configuration */
  private readonly priceConfig: PriceCalculationConfig;

  /** Cache of id -> v2 item (from the bulk /v2/items list), used to resolve set sibling parts by id */
  private itemsListCache: Map<string, any> | null = null;
  private itemsListCachePromise: Promise<void> | null = null;

  /**
   * Creates a new MarketService instance
   * 
   * @param httpClient - HTTP client implementing IHttpClient
   * @param priceConfig - Optional price calculation configuration
   */
  constructor(
    private readonly httpClient: IHttpClient,
    priceConfig: Partial<PriceCalculationConfig> = {}
  ) {
    this.priceConfig = { ...DEFAULT_PRICE_CONFIG, ...priceConfig };
  }

  // =====================================
  // API METHODS - Item Fetching
  // =====================================

  /**
   * Fetches all available items from Warframe Market
   */
  async getAllItems<T = any>(): Promise<WarframeItemsResponse> {
    if (DEBUG) console.log("🔄 Fetching all Warframe items...");
    return this.httpClient.get<WarframeItemsResponse>(`${API_URLS.WARFRAME_MARKET_V2}/items`);
  }

  /**
   * Fetches any v2 collection localized into `lang` via the `Language:` request
   * header. warframe.market returns `i18n.{en, <lang>}` per entity for that one
   * call, so a single request builds a full dictionary for a scope+language.
   * Used by the translation collector (sync_translations.ts).
   *
   * @param path - v2 collection path, e.g. '/items', '/riven/weapons', '/locations'
   * @param lang - warframe.market language code sent as the `Language` header
   */
  async getLocalizedCollection<T = any>(path: string, lang: string): Promise<T> {
    if (DEBUG) console.log(`🌐 Fetching ${path} (lang=${lang})...`);
    return this.httpClient.get<T>(`${API_URLS.WARFRAME_MARKET_V2}${path}`, {
      headers: { Language: lang }
    });
  }

  /**
   * Fetches detailed information for a single item
   * Uses v2 API and transforms response to v1-compatible format for database compatibility
   * 
   * @param urlName - URL-friendly item name (slug)
   */
  async getItemDetails<T = any>(urlName: string): Promise<T> {
    if (DEBUG) console.log(`🔄 Fetching item: ${urlName}...`);

    // Fetch from v2 API
    const v2Response = await this.httpClient.get<{ data: any }>(
      `${API_URLS.WARFRAME_MARKET_V2}/items/${urlName}`
    );

    // Transform v2 response to v1-compatible format
    const v2Item = v2Response.data;
    const v1Item = await this.transformV2ItemToV1(v2Item);

    // Return in v1-compatible format: { payload: { item: {...} } }
    return {
      payload: {
        item: v1Item
      }
    } as T;
  }

  /**
   * Transforms v2 API item to v1-compatible format for database compatibility
   * 
   * ## Field Mapping (v2 → v1/Database)
   * 
   * | v2 Field           | v1/DB Field        | Description                              |
   * |--------------------|--------------------|------------------------------------------|
   * | id                 | id                 | Unique identifier                        |
   * | slug               | url_name           | URL-friendly name                        |
   * | i18n.{lang}.name   | item_name, {lang}.item_name | Localized item names          |
   * | i18n.{lang}.icon   | icon, {lang}.icon  | Icon paths                               |
   * | i18n.{lang}.thumb  | thumb, {lang}.thumb| Thumbnail paths                          |
   * | i18n.{lang}.description | {lang}.description | Localized descriptions             |
   * | tags               | tags               | Item categorization tags                 |
   * | maxRank            | mod_max_rank       | Maximum mod rank (for mods)              |
   * | ducats             | ducats             | Ducat value                              |
   * | tradingTax         | trading_tax        | Trading tax in credits                   |
   * | maxAmberStars      | max_amber_stars    | Ayatan: max amber stars                  |
   * | maxCyanStars       | max_cyan_stars     | Ayatan: max cyan stars                   |
   * | baseEndo           | base_endo          | Ayatan: base endo value                  |
   * | endoMultiplier     | endo_multiplier    | Ayatan: endo multiplier                  |
   * | vaulted            | vaulted            | Whether item is vaulted                  |
   * | subtypes           | subtypes           | Item variants (relic refinements, etc.)  |
   * 
   * @param v2Item - Item from v2 API
   * @returns Item in v1-compatible format
   */
  private async transformV2ItemToV1(v2Item: any): Promise<any> {
    const i18n = v2Item.i18n || {};
    const enData = i18n.en || {};
    
    // Build the base item structure
    const v1Item: any = {
      id: v2Item.id,
      url_name: v2Item.slug,
      item_name: enData.name || v2Item.slug,
      thumb: enData.thumb || '',
      icon: enData.icon || '',
      icon_format: 'land',
      tags: v2Item.tags || [],
      
      // V2 enrichment flags
      v2_enriched: true,
      v2_enriched_at: new Date()
    };
    
    // Optional fields - only add if present in v2 response
    if (v2Item.maxRank !== undefined) {
      v1Item.mod_max_rank = v2Item.maxRank;
    }
    if (v2Item.ducats !== undefined) {
      v1Item.ducats = v2Item.ducats;
    }
    if (v2Item.tradingTax !== undefined) {
      v1Item.trading_tax = v2Item.tradingTax;
    }
    if (v2Item.vaulted !== undefined) {
      v1Item.vaulted = v2Item.vaulted;
    }
    if (v2Item.subtypes !== undefined) {
      v1Item.subtypes = v2Item.subtypes;
    }
    if (v2Item.masteryLevel !== undefined) {
      v1Item.mastery_level = v2Item.masteryLevel;
    }
    
    // Ayatan sculpture specific fields
    if (v2Item.maxAmberStars !== undefined) {
      v1Item.max_amber_stars = v2Item.maxAmberStars;
    }
    if (v2Item.maxCyanStars !== undefined) {
      v1Item.max_cyan_stars = v2Item.maxCyanStars;
    }
    if (v2Item.baseEndo !== undefined) {
      v1Item.base_endo = v2Item.baseEndo;
    }
    if (v2Item.endoMultiplier !== undefined) {
      v1Item.endo_multiplier = v2Item.endoMultiplier;
    }
    
    // Build items_in_set array. The v2 API exposes sibling set members via
    // `setParts` (an array of item ids, including the item's own id) rather
    // than embedding their full data like v1 did. Resolve each id against the
    // bulk /v2/items list (cached) to reconstruct the full sibling list; items
    // with no setParts (standalone, non-set items) keep the single self entry.
    if (Array.isArray(v2Item.setParts) && v2Item.setParts.length > 1) {
      await this.ensureItemsListCache();
      v1Item.items_in_set = v2Item.setParts.map((partId: string) =>
        this.buildItemInSetEntryFromId(partId, v2Item, i18n)
      );
    } else {
      v1Item.items_in_set = [this.buildItemInSetEntry(v2Item, i18n)];
    }
    
    // Add all localized data
    const languages = Object.keys(i18n);
    for (const lang of languages) {
      const langData = i18n[lang];
      v1Item[lang] = {
        item_name: langData.name || v2Item.slug,
        description: langData.description || '',
        wiki_link: langData.wikiLink || `https://warframe.fandom.com/wiki/${encodeURIComponent(enData.name || v2Item.slug)}`,
        icon: langData.icon || enData.icon || '',
        thumb: langData.thumb || enData.thumb || '',
        drop: langData.drop || []
      };
    }
    
    return v1Item;
  }

  /**
   * Builds an items_in_set entry from v2 item data
   * This creates the nested item structure expected by the database
   */
  private buildItemInSetEntry(v2Item: any, i18n: any): any {
    const enData = i18n.en || {};
    
    const entry: any = {
      id: v2Item.id,
      url_name: v2Item.slug,
      icon_format: 'land',
      sub_icon: enData.subIcon || null,
      thumb: enData.thumb || '',
      icon: enData.icon || '',
      tags: v2Item.tags || []
    };
    
    // Optional fields
    if (v2Item.maxRank !== undefined) {
      entry.mod_max_rank = v2Item.maxRank;
    }
    if (v2Item.tradingTax !== undefined) {
      entry.trading_tax = v2Item.tradingTax;
    }
    if (v2Item.masteryLevel !== undefined) {
      entry.mastery_level = v2Item.masteryLevel;
    }
    if (v2Item.ducats !== undefined) {
      entry.ducats = v2Item.ducats;
    }
    
    // Add all localized data to the entry
    const languages = Object.keys(i18n);
    for (const lang of languages) {
      const langData = i18n[lang];
      entry[lang] = {
        item_name: langData.name || v2Item.slug,
        description: langData.description || '',
        wiki_link: langData.wikiLink || `https://warframe.fandom.com/wiki/${encodeURIComponent(enData.name || v2Item.slug)}`,
        icon: langData.icon || enData.icon || '',
        thumb: langData.thumb || enData.thumb || '',
        drop: langData.drop || []
      };
    }
    
    return entry;
  }

  /**
   * Resolves a set sibling's id against the cached bulk item list and builds
   * its items_in_set entry. Falls back to the currently-processed item's own
   * data when the id matches it (avoids an unnecessary cache lookup), and to
   * a minimal id-only entry if the id isn't found in the cache (e.g. a
   * newly-added item the cached list snapshot predates).
   */
  private buildItemInSetEntryFromId(partId: string, currentV2Item: any, currentI18n: any): any {
    if (partId === currentV2Item.id) {
      return this.buildItemInSetEntry(currentV2Item, currentI18n);
    }

    const cached = this.itemsListCache?.get(partId);
    if (!cached) {
      return this.buildItemInSetEntry({ id: partId, slug: partId, tags: [] }, {});
    }

    return this.buildItemInSetEntry(cached, cached.i18n || {});
  }

  /**
   * Lazily fetches and caches the bulk /v2/items list (id -> item), used to
   * resolve set sibling parts (which the v2 API only references by id via
   * `setParts`) without an extra HTTP call per sibling.
   */
  private async ensureItemsListCache(): Promise<void> {
    if (this.itemsListCache) return;
    if (!this.itemsListCachePromise) {
      this.itemsListCachePromise = this.getAllItems()
        .then((res: any) => {
          const map = new Map<string, any>();
          for (const item of res?.data || []) {
            map.set(item.id, item);
          }
          this.itemsListCache = map;
        })
        .catch(() => {
          this.itemsListCache = new Map();
        });
    }
    await this.itemsListCachePromise;
  }

  /**
   * Fetches item details from v2 API (raw response)
   * Used internally for enrichment data
   * 
   * @param urlName - URL-friendly item name
   * @returns v2 item data or null if not available
   */
  async getItemDetailsV2(urlName: string): Promise<{
    id: string;
    slug: string;
    tags?: string[];
    maxAmberStars?: number;
    maxCyanStars?: number;
    baseEndo?: number;
    endoMultiplier?: number;
  } | null> {
    try {
      const response = await this.httpClient.get<{ data: any }>(
        `${API_URLS.WARFRAME_MARKET_V2}/items/${urlName}`
      );
      return response.data;
    } catch {
      return null;
    }
  }

  /**
   * Fetches current orders for an item using v2 API
   * Transforms v2 response to v1-compatible format for OrderCalculator
   * 
   * @param urlName - URL-friendly item name
   */
  /**
   * Newest visible orders across ALL items: `/v2/orders/recent` returns up to
   * 500 orders from online users created in the last 4 h and is refreshed
   * upstream once a minute. One call tells the price sync which items changed
   * (services/PriceRefreshScheduler.ts) instead of re-downloading every order
   * book. Malformed rows are dropped.
   */
  async getRecentOrders(): Promise<Array<{ itemId: string; createdAt?: string; updatedAt?: string; type?: string; platinum?: number; rank?: number }>> {
    const response = await this.httpClient.get<{ data?: unknown }>(
      `${API_URLS.WARFRAME_MARKET_V2}/orders/recent`
    );
    const rows = Array.isArray(response?.data) ? response.data : [];
    return rows.filter(
      (o: any): o is { itemId: string; createdAt?: string; updatedAt?: string; type?: string; platinum?: number; rank?: number } =>
        !!o && typeof o.itemId === 'string' && o.itemId.length > 0
    );
  }

  async getItemOrders<T = any>(urlName: string): Promise<T> {
    if (DEBUG) console.log(`🔄 Fetching orders (v2) for: ${urlName}...`);
    
    // Use v2 API endpoint
    const v2Response = await this.httpClient.get<{ data: any[] }>(
      `${API_URLS.WARFRAME_MARKET_V2}/orders/item/${urlName}`
    );
    
    // Transform v2 response to v1-compatible format
    const transformedOrders = this.transformV2OrdersToV1(v2Response.data || []);
    
    // Return in v1-compatible format
    return {
      payload: {
        orders: transformedOrders
      }
    } as T;
  }

  /**
   * Transforms v2 API orders to v1-compatible format
   * 
   * ## Field Mapping (v2 → v1)
   * 
   * | v2 Field      | v1 Field        | Description                                    |
   * |---------------|-----------------|------------------------------------------------|
   * | type          | order_type      | 'buy' or 'sell'                                |
   * | platinum      | platinum        | Price in platinum                              |
   * | modRank       | mod_rank        | Mod rank (0-10 for mods, undefined otherwise)  |
   * | quantity      | quantity        | Number of items                                |
   * | createdAt     | creation_date   | ISO date string                                |
   * | updatedAt     | last_update     | ISO date string                                |
   * | user.status   | user.status     | 'ingame', 'online', or 'offline'               |
   * | user.ingameName| user.ingame_name| Player's in-game name                         |
   * | amberStars    | amber_stars     | Ayatan sculptures: amber stars socketed (0-2)  |
   * | cyanStars     | cyan_stars      | Ayatan sculptures: cyan stars socketed (0-4)   |
   * | subtype       | subtype         | Item variant (e.g., 'intact', 'radiant')       |
   * 
   * ## mod_rank Usage
   * 
   * The `mod_rank` field is used differently depending on item type:
   * 
   * 1. **Mods**: Represents the mod's current rank (0 to mod_max_rank)
   *    - When filtering, only orders matching the item's `mod_max_rank` are considered
   *    - Example: A rank 10 Vitality mod order has `mod_rank: 10`
   * 
   * 2. **Riven Mods**: Represents the riven's rank (typically 0-8)
   *    - Used in endo calculation formulas
   * 
   * 3. **Ayatan Sculptures**: Not used for rank, uses `amber_stars`/`cyan_stars` instead
   *    - Empty sculpture: amberStars=0, cyanStars=0
   *    - Filled sculpture: varies by sculpture type
   * 
   * 4. **Other Items**: `mod_rank` is undefined
   * 
   * @param v2Orders - Orders from v2 API
   * @returns Orders in v1-compatible format
   */
  private transformV2OrdersToV1(v2Orders: any[]): any[] {
    return v2Orders.map(order => ({
      order_type: order.type, // v2 uses 'type', v1 uses 'order_type'
      platinum: order.platinum,
      // v2 API uses 'rank' for mods/arcanes (not modRank)
      mod_rank: order.rank ?? order.modRank, // v2 uses 'rank', fallback to modRank for compatibility
      quantity: order.quantity,
      // Ayatan sculpture specific fields
      amber_stars: order.amberStars,
      cyan_stars: order.cyanStars,
      // Item variant (relics: intact/exceptional/flawless/radiant)
      subtype: order.subtype,
      user: {
        status: order.user?.status || 'offline',
        ingame_name: order.user?.ingameName,
        id: order.user?.id,
        region: order.user?.region,
        reputation: order.user?.reputation,
        avatar: order.user?.avatar
      },
      platform: order.platform,
      region: order.region,
      creation_date: order.createdAt,
      last_update: order.updatedAt,
      visible: order.visible,
      id: order.id
    }));
  }

  /**
   * Fetches statistics for an item
   * 
   * @param urlName - URL-friendly item name
   */
  async getItemStatistics<T = any>(urlName: string): Promise<T> {
    // Secondary data from a deprecated endpoint that stalls from some egress
    // IPs: fail fast and once, and let getItemPrices carry the stored values.
    return this.httpClient.get<T>(
      `${API_URLS.WARFRAME_MARKET}/items/${urlName}/statistics`,
      { timeout: STATISTICS_TIMEOUT_MS, maxRetries: 1 }
    );
  }

  /**
   * The 48-hour points of an item, from the store while `usable` accepts them. The store only saves requests: when
   * the database does not answer, warframe.market is asked, as without a store.
   */
  private async get48hStatistics(
    urlName: string,
    usable: (points: IStatisticsDataPoint[], ageMs: number) => boolean
  ): Promise<IStatisticsDataPoint[]> {
    const store = this.priceConfig.statisticsStore;
    const missed = (error: any) => {
      console.warn(`⚠ Statistics store: ${urlName}: ${error?.message || error}`);
      return null;
    };
    const stored = await store?.read(urlName).catch(missed);
    if (stored && usable(stored.points, stored.ageMs)) return stored.points;
    const response = await this.getItemStatistics<{
      payload: { statistics_closed: { '48hours': IStatisticsDataPoint[] } }
    }>(urlName);
    const points = response?.payload?.statistics_closed?.['48hours'];
    // An answer without the list is not "no trades": do not remember it.
    if (points) await store?.write(urlName, points).catch(missed);
    return points || [];
  }

  // =====================================
  // API METHODS - Riven Fetching
  // =====================================

  /**
   * Fetches all Riven weapons from API
   */
  async getRivens<T = any>(): Promise<T> {
    if (DEBUG) console.log("🔄 Fetching Riven mods...");
    return this.httpClient.get<T>(`${API_URLS.WARFRAME_MARKET}/riven/items`);
  }

  /**
   * Fetches Riven orders for a weapon
   * 
   * @param weaponName - Weapon URL name
   */
  async getRivenOrders<T = any>(weaponName: string): Promise<T> {
    if (DEBUG) console.log(`🔄 Fetching Riven orders for: ${weaponName}...`);
    return this.httpClient.get<T>(
      `${API_URLS.WARFRAME_MARKET}/riven/items/${weaponName}/orders`
    );
  }

  /**
   * Fetches Riven auctions
   */
  async getAuctions<T = any>(): Promise<T> {
    if (DEBUG) console.log("🔄 Fetching Riven auctions...");
    return this.httpClient.get<T>(
      `${API_URLS.WARFRAME_MARKET}/auctions/search?type=riven&buyout_policy=direct`
    );
  }

  // =====================================
  // PRICE CALCULATION METHODS
  // =====================================

  /**
   * Calculates complete price data for an item
   * Combines order data and statistics for comprehensive pricing
   * 
   * Handles different item types:
   * - Mods: filters by mod_max_rank
   * - Ayatan sculptures: filters for filled sculptures (max amber/cyan stars)
   * - Other items: no special filtering
   * 
   * @param item - Market item with url_name, items_in_set, and optional star capacity
   * @param retryAttempt - Current retry attempt (internal use)
   */
  async getItemPrices(
    item: { 
      url_name: string; 
      items_in_set?: Array<{ mod_max_rank?: number }>;
      /** Ayatan: max amber stars for filled sculpture */
      max_amber_stars?: number;
      /** Ayatan: max cyan stars for filled sculpture */
      max_cyan_stars?: number;
      /** Last stored market data, carried forward when statistics are not fetched. */
      market?: { volume?: number; avg_price?: number; last_completed?: any };
    },
    retryAttempt: number = 0
  ): Promise<{
    buy: number;
    sell: number;
    buyAvg: number;
    sellAvg: number;
    volume: number;
    avg_price: number;
    last_completed: any;
    not_found?: boolean;
    /** True when the fetch failed (block, network, 5xx): an empty result, not an empty market. */
    failed?: boolean;
    /** Why it failed (truncated), when `failed`. */
    error?: string;
    /** Per-rank flip ladder + stat blocks — present only for rank-able mods. */
    flip?: IModFlipData;
    /** Per-rank prices for every ranked item type (mods, arcanes, etc.). */
    rankPrices?: IRankPriceData;
    /** Per-star prices for every Ayatan sculpture variant. */
    ayatanPrices?: IAyatanPriceData;
    /** Dominant order subtype (e.g. relic 'intact'), for the stored depth ladder. */
    subtype?: string;
    /** Order-book depth (price × quantity levels) for the bulk buy/sell modeler. */
    depth?: { buy: Array<{ price: number; quantity: number; orders: number }>; sell: Array<{ price: number; quantity: number; orders: number }> };
    /** Best few NAMED orders per side, for the order-book dialog's whisper buttons. */
    topOrders?: { buy: ITopOrder[]; sell: ITopOrder[] };
  }> {
    try {
      // Anti-detection pacing now happens once per HTTP request inside
      // httpClient.get() itself, so every call site is covered (previously
      // only orders/stats fetches paced themselves here, leaving calls like
      // getAllItems with no delay at all). No delay call needed here anymore.

      // Fetch orders
      const ordersResponse = await this.getItemOrders<{ payload: { orders: any[] } }>(item.url_name);

      // Get mod max rank if applicable (for mods)
      const maxRank = item.items_in_set?.[0]?.mod_max_rank;

      // Most-liquid variant for subtype-bearing items (relics: intact/exceptional/
      // flawless/radiant). Undefined for mods/sculptures/plain items. Applied to BOTH
      // the order prices and the statistics below so the stored baseline is
      // like-for-like (buy/sell/avg_price all describe the same tier).
      const subtype = OrderCalculator.dominantSubtype(ordersResponse.payload.orders);

      // The headline buy/sell for a going rate (0 = the order book's own median), credibility-fenced.
      const pricesAt = (goingRate: number) => OrderCalculator.calculatePrices(ordersResponse.payload.orders, {
        maxRank,
        subtype,
        goingRate,
        fenceOutliers: true,
        // Ayatan sculpture filtering for filled sculptures
        maxAmberStars: item.max_amber_stars,
        maxCyanStars: item.max_cyan_stars
      });

      const topOrdersAt = (goingRate: number) => OrderCalculator.topOrders(ordersResponse.payload.orders, {
        subtype,
        goingRate,
        // Same filled-sculpture resolution as the headline price above, so the
        // dialog's best sellers/buyers describe the same star tier it shows.
        maxAmberStars: item.max_amber_stars,
        maxCyanStars: item.max_cyan_stars
      });

      // Fetch statistics ONCE (v1 endpoint, no v2 equivalent). The maxed-rank
      // aggregate below is secondary display data (volume/avg_price/
      // last_completed); the buy/sell prices above (v2 orders) are the primary
      // inputs every calculator relies on, so a statistics-only failure must NOT
      // discard them — degrade to zero-volume stats. Only re-throw on a
      // rate-limit (429) so the outer retry handler kicks in. We keep the RAW
      // 48h array so the mod-flip ladder below can reuse it with zero extra
      // fetches (the array already carries both the rank-0 and max-rank series).
      let rawStats48h: IStatisticsDataPoint[] = [];
      let stats: { volume: number; avg_price: number; last_completed: any };
      // True when `stats` is the item's last stored snapshot rather than a fresh
      // 48h aggregate: still worth showing, but too old to fence live prices with.
      let statsCarried = false;
      if (!this.priceConfig.fetchStatistics) {
        const prev = item.market;
        stats = {
          volume: prev?.volume ?? 0,
          avg_price: prev?.avg_price ?? 0,
          last_completed: prev?.last_completed ?? null,
        };
        statsCarried = true;
      } else try {
        const total = (points: IStatisticsDataPoint[]) => StatisticsCalculator.calculate(points, {
          modRank: maxRank,
          subtype,
          amberStars: item.max_amber_stars,
          cyanStars: item.max_cyan_stars,
        });
        rawStats48h = await this.get48hStatistics(item.url_name, (points, ageMs) => {
          const { volume, avg_price } = total(points);
          const shown = (rate: number) => {
            const { buy, sell } = pricesAt(rate);
            return JSON.stringify([buy, sell, topOrdersAt(rate)]);
          };
          const decides = shown(avg_price) !== shown(0);
          return ageMs < statisticsMaxAgeMs(volume, decides);
        });
        stats = total(rawStats48h);
      } catch (statsError: any) {
        if (this.isRateLimitError(statsError)) {
          throw statsError;
        }
        if (DEBUG) {
          console.log(`⚠ Statistics unavailable for ${item.url_name}, using order prices only:`, statsError.message);
        }
        // Keep the last stored aggregate instead of zeroing it: v1 statistics
        // are deprecated and stall from some egress IPs (gsearch, 2026-11-20),
        // and a timeout must not wipe an item's volume - the price scheduler's
        // liquidity tiers and every volume-weighted view read it.
        const prev = item.market;
        rawStats48h = [];
        stats = {
          volume: prev?.volume ?? 0,
          avg_price: prev?.avg_price ?? 0,
          last_completed: prev?.last_completed ?? null,
        };
        statsCarried = true;
      }

      // Mod-flip data (Endo Exchange): for a rank-able mod, extract the full
      // per-rank ask/bid ladder + the rank-0/max 48h stat blocks from the orders
      // + stats we ALREADY fetched — no additional requests. Gated to real mods
      // with a known rarity tier so we don't store ladders for arcanes (ranked
      // by duplicates, not endo) or items whose fusion cost we can't compute.
      let flip: IModFlipData | undefined;
      const rankPrices =
        typeof maxRank === 'number' && maxRank > 0
          ? buildRankPriceData(ordersResponse.payload.orders, rawStats48h, maxRank)
          : undefined;
      const hasAyatanStats =
        typeof item.max_amber_stars === 'number' || typeof item.max_cyan_stars === 'number';
      const ayatanPrices = hasAyatanStats
        ? buildAyatanPriceData(
            ordersResponse.payload.orders,
            rawStats48h,
            item.max_amber_stars ?? 0,
            item.max_cyan_stars ?? 0,
          )
        : undefined;
      const set0: any = (item as any).items_in_set?.[0];
      const modTags: string[] = (set0 && set0.tags) || [];
      const modRarity: string = (set0 && set0.rarity) || '';
      const isFlippableMod =
        typeof maxRank === 'number' &&
        maxRank > 0 &&
        modTags.includes('mod') &&
        rarityTier(modRarity) > 0 &&
        isEndoRankableMod(item.url_name, modTags);
      if (isFlippableMod) {
        try {
          flip = buildModFlipData(ordersResponse.payload.orders, rawStats48h, {
            rarity: modRarity,
            maxRank: maxRank as number,
          });
        } catch (flipError: any) {
          // Never let flip extraction fail a price sync — it's additive data.
          if (DEBUG) console.log(`⚠ Flip data skipped for ${item.url_name}:`, flipError?.message);
        }
      }

      // The item's going rate — the 48h volume-weighted average of completed
      // trades — anchors the credibility band that fences bulk/bait orders out of
      // the headline best buy/sell (a bulk buyer bidding 42p on an Ayatan
      // sculpture that really trades ~10p must not set `buy`). Falls back to the
      // order-book median inside OrderCalculator when volume is too low to have an
      // average. Computed here (not before the stats fetch) so it is available.
      // A carried-forward average can be weeks old; fencing against it would cut
      // real price moves, so it falls back to the live order-book median (0).
      const goingRate = statsCarried ? 0 : stats.avg_price;

      const prices = pricesAt(goingRate);

      // Compact order-book depth (bulk buy/sell modeler) — extracted from the
      // orders we ALREADY fetched, so the request path can later serve it from
      // the database instead of hitting warframe.market live. Same dominant
      // subtype as the prices above, so it describes the same tier.
      const depth = OrderCalculator.depthLadder(ordersResponse.payload.orders, subtype);

      // Best few NAMED, contactable orders per side — powers the order-book
      // dialog's "best sellers / best buyers" list and its trade-whisper buttons.
      // Same subtype + credibility band as the headline price above.
      const topOrders = topOrdersAt(goingRate);

      return {
        ...prices,
        ...stats,
        ...(subtype ? { subtype } : {}),
        depth,
        topOrders,
        ...(rankPrices ? { rankPrices } : {}),
        ...(ayatanPrices ? { ayatanPrices } : {}),
        ...(flip ? { flip } : {})
      };
    } catch (error: any) {
      return this.handlePriceError(error, item, retryAttempt);
    }
  }

  /**
   * Detects whether an error represents API rate limiting (HTTP 429).
   * Used to decide when a failure warrants a backoff-and-retry vs. graceful
   * degradation.
   */
  private isRateLimitError(error: any): boolean {
    const status = error?.response?.status;
    return status === 429 || !!error?.message?.includes('429');
  }

  /**
   * Gets item statistics (volume, average price)
   * Uses StatisticsCalculator for calculations.
   * 
   * @param urlName - Item URL name
   * @param maxRank - Maximum mod rank filter
   */
  async calculateStatistics(
    urlName: string,
    maxRank: number | undefined
  ): Promise<{ volume: number; avg_price: number; last_completed: any }> {
    // Anti-detection pacing now happens once per HTTP request inside
    // httpClient.get() itself - see calculatePrices() above for why the
    // explicit per-call-site delay was removed.
    const statsResponse = await this.getItemStatistics<{
      payload: { statistics_closed: { '48hours': any[] } }
    }>(urlName);

    const stats = statsResponse.payload.statistics_closed['48hours'];

    return StatisticsCalculator.calculate(stats, { modRank: maxRank });
  }

  /**
   * Extracts buy/sell prices from orders data
   * Uses OrderCalculator for calculations.
   */
  calculateBuySellPrices(
    orders: any[],
    maxRank: number | undefined
  ): { buy: number; sell: number; buyAvg: number; sellAvg: number } {
    return OrderCalculator.calculatePrices(orders, { maxRank });
  }

  // =====================================
  // ERROR HANDLING
  // =====================================

  /**
   * Handles errors during price fetching with retry logic
   */
  private async handlePriceError(
    error: any,
    item: { url_name: string; items_in_set?: Array<{ mod_max_rank?: number }> },
    retryAttempt: number
  ): Promise<{
    buy: number;
    sell: number;
    buyAvg: number;
    sellAvg: number;
    volume: number;
    avg_price: number;
    last_completed: any;
    not_found?: boolean;
    /** True when the fetch failed (block, network, 5xx): an empty result, not an empty market. */
    failed?: boolean;
    /** Why it failed (truncated), when `failed`. */
    error?: string;
  }> {
    const status = error?.response?.status || (error?.message?.includes('429') ? 429 : 0);

    // Handle rate limiting with capped, backing-off retry. The cap prevents a
    // persistently rate-limited/blocked item from spinning forever and
    // stalling a bulk sync on a single item.
    if (this.isRateLimitError(error)) {
      if (retryAttempt >= PRICE_ERROR_MAX_RETRIES) {
        console.error(`✗ Rate limit persisted for ${item.url_name} after ${PRICE_ERROR_MAX_RETRIES} retries, skipping.`);
        return this.createEmptyPriceResult(false, error);
      }
      // Exponential backoff with jitter, capped.
      const backoff = Math.min(2000 * Math.pow(2, retryAttempt), 30000);
      const delay = backoff + Math.random() * 1000;
      if (DEBUG) console.log(`⏳ Rate limited on ${item.url_name}, waiting ${Math.round(delay)}ms (retry ${retryAttempt + 1}/${PRICE_ERROR_MAX_RETRIES})...`);
      await sleep(delay);
      return this.getItemPrices(item, retryAttempt + 1);
    }

    // Handle not found
    if (status === 404 || error?.message?.includes('404')) {
      if (DEBUG) console.log(`⚠ Item not found: ${item.url_name}`);
      return this.createEmptyPriceResult(true);
    }

    // Log other errors (keep this one as it's important)
    console.error(`✗ Error fetching prices for ${item.url_name}:`, error.message);
    return this.createEmptyPriceResult(false, error);
  }

  /**
   * Creates an empty price result for error cases
   */
  private createEmptyPriceResult(notFound: boolean, failure?: unknown): {
    buy: number;
    sell: number;
    buyAvg: number;
    sellAvg: number;
    volume: number;
    avg_price: number;
    last_completed: any;
    not_found?: boolean;
    /** True when the fetch failed (block, network, 5xx): an empty result, not an empty market. */
    failed?: boolean;
    /** Why it failed (truncated), when `failed`. */
    error?: string;
  } {
    return {
      buy: 0,
      sell: 0,
      buyAvg: 0,
      sellAvg: 0,
      volume: 0,
      avg_price: 0,
      last_completed: null,
      not_found: notFound,
      // A failed fetch must not pass for an empty market: the price sync
      // would treat the item as refreshed and leave it stale.
      ...(failure !== undefined
        ? { failed: true, error: String((failure as any)?.message ?? failure).slice(0, 200) }
        : {})
    };
  }

  // =====================================
  // ITEM PROCESSING
  // =====================================

  /**
   * Processes an item for frontend display
   * 
   * @param item - Raw market item
   * @returns Processed item for display, or empty string if invalid
   */
  processItemForDisplay(item: any): any {
    const { item_name, thumb, market, url_name, items_in_set, priceUpdate } = item;

    // Validate required data
    if (!market) {
      return '';
    }

    if (!items_in_set || items_in_set.length === 0) {
      return '';
    }

    const { tags } = items_in_set[0];

    return {
      item_name,
      thumb,
      url_name,
      market: {
        ...market,
        diff: market.sell - market.buy
      },
      tags,
      set: items_in_set.length > 1,
      priceUpdate
    };
  }

  // =====================================
  // UTILITY METHODS
  // =====================================

  /**
   * Tests API connection
   */
  async testConnection(): Promise<boolean> {
    try {
      const result = await this.getAllItems();
      return !!(result && result.data && result.data.length > 0);
    } catch (error: any) {
      console.error("Connection test failed:", error.message);
      return false;
    }
  }
}
