import "./env";
import { Request } from 'express';
import server from "./Express/ExpressSetup";
import { serverConfig } from "./Express/config";
import { MongooseServer, mongoose } from "./database";
import { Warframe } from "./warframe";
import { startCacheWarmer } from "./services/CacheWarmer";
import { TranslationService } from "./services/TranslationService";
import { PushAlertService } from "./services/PushAlertService";
import { parseSubscribeBody } from "./services/pushValidate";
import { firebaseAuth } from "./services/firebaseToken";
import { UserDataService } from "./services/UserDataService";
import { isSection, sanitizeLocale } from "./services/userValidate";
import { AdFreeService } from "./services/AdFreeService";
import { AdFreeStore } from "./services/AdFreeStore";
import { NowpaymentsClient, nowpaymentsConfigFromEnv } from './services/NowpaymentsClient';
import { PaypalClient, paypalConfigFromEnv } from "./services/PaypalClient";
import type { AuthedRequest } from "./Express/Express.interface";
import { startErrorReporting } from './services/ErrorReporting';
import { createPriceFreshness } from './services/PriceFreshness';
import { ApiKeys } from './services/account/ApiKeys';
import { removeAllChats } from './services/account/Chats';
import { ensureAccountIndexes } from './services/account/indexes';
import { mountAccountRoutes } from './services/account/routes';
import { AlertDispatcher } from './services/alerts/dispatcher';
import { telegram } from './services/alerts/telegram';
import { mountPublicApi } from './services/publicApi/routes';
import { SitePages } from './services/publicApi/sitePages';
import { LoopbackReads } from './services/publicApi/siteReads';
import { apiOrigin } from './services/publicOrigin';
import { BaroService, webSources } from './services/baro/BaroService';
import { SiteFeedback } from './services/siteFeedback';
import { PRICES_SYNC_ID, SYNC_STATUS_COLLECTION, createSyncStatusReader } from './services/SyncStatus';

startErrorReporting('api');

async function main() {
    await MongooseServer.startConnectionPromise();
    console.log("Start express");
    const m = new Warframe();
    // Newest-price age for /health, queried at most once a minute.
    const priceFreshness = createPriceFreshness(() => m.getNewestPriceUpdate());
    // The price sync runs on another host; its heartbeat says WHY prices stop
    // (warframe.market challenge on the egress, dead process, DB tunnel down).
    const pricesSync = createSyncStatusReader(async () => {
        const db = mongoose.connection?.db;
        return db ? (await db.collection<{ _id: string }>(SYNC_STATUS_COLLECTION).findOne({ _id: PRICES_SYNC_ID })) as any : null;
    });
    // Liveness/readiness probe for the uptime monitor (.github/workflows/uptime.yml)
    // and the post-deploy smoke check. Deliberately CHEAP and UNCACHED: `/` returns
    // the whole item catalogue, which is far too expensive to poll every few
    // minutes, and any cached route keeps answering "fine" after the process
    // behind it has stopped. Reports mongo separately from the process, because
    // "express is up but the DB is gone" is a real and otherwise silent failure.
    // prices_updated_at / prices_age_s let the monitor alert on frozen prices
    // separately; `ok` stays mongo-only (see services/PriceFreshness.ts).
    server.getJsonLive('health', async (): Promise<any> => {
        const mongoUp = mongoose.connection?.readyState === 1;
        return {
            ok: mongoUp,
            mongo: mongoUp ? "up" : "down",
            uptime_s: Math.round(process.uptime()),
            ts: new Date().toISOString(),
            ...(mongoUp ? await priceFreshness() : { prices_updated_at: null, prices_age_s: null }),
            prices_sync: mongoUp ? await pricesSync() : null,
        };
    });
    server.getJsonCache('/', async (req: Request): Promise<any> => {
        const results = await m.getItemsDatabaseServer();
        return results;
    });
    server.getJson('set/:url_name', async (req: Request): Promise<any> => {
        const url_name = req.params.url_name;
        const results = await m.getSet(url_name);
        return results;
    });
    // Set DETAIL page bundle: the set, every part with its quantity_for_set,
    // full market blocks (median / moving_avg / min-max / depth ladder) and each
    // item's daily price series — one cached request instead of the 5-12 the
    // page would otherwise fan out. `/set/:url_name` above is left untouched.
    server.getJson('set_full/:url_name', async (req: Request): Promise<any> => {
        const url_name = req.params.url_name;
        return m.getSetFull(url_name);
    });
    server.getJsonCache('sets_comparison', async (req: Request): Promise<any> => {
        const sets = await m.getSetsComparison();
        return { sets };
    });
    const buildRelicsBoard = async (): Promise<any> => ({ relics: await m.getRelicsEv() });
    const relicsBoard = () => server.readShared('relics_ev', buildRelicsBoard);
    server.getJsonCache('relics_ev', buildRelicsBoard);
    server.getJson('rivens', async (req: Request): Promise<any> => {
        return m.rivenMods();
    });   
    server.getJson('relics', async (req: Request): Promise<any> => {
        return m.relics();
    });
    // i18n: localized `{ slug -> name }` dictionary for one game-noun scope +
    // language. English needs no dictionary (names are already the canonical
    // `item_name`). Scope/lang are whitelisted so the cache (keyed by URL) can't
    // be flooded with arbitrary keys. Cached like the other read aggregates.
    server.getJsonCache('i18n/:scope/:lang', async (req: Request): Promise<any> => {
        const { scope, lang } = req.params;
        if (!TranslationService.isValidScope(scope) || !TranslationService.isValidLang(lang)) {
            return { scope, lang, map: {} };
        }
        const map = await m.getTranslations(scope, lang);
        return { scope, lang, map };
    });
    server.getJsonProtected('build_relics', async (req: Request): Promise<any> => {
         return m.buildRelics();
    });
    server.getJson('relic/:url_name', async (req: Request): Promise<any> => {
        const url_name = req.params.url_name;
        const results = await m.getRelic(url_name);
        return results;
    });
    // Single relic's "open vs sell vs keep" EV row — the payload the relic detail
    // page renders (rewards with authoritative WFCD chances, per-part vault flags,
    // the relic's market book). Cached like the other read aggregates; keyed by
    // url_name so a relic page and its value-board row stay in lockstep.
    server.getJsonCache('relic_ev/:url_name', async (req: Request): Promise<any> => {
        const url_name = req.params.url_name;
        return m.getRelicEv(url_name, async () => (await relicsBoard()).relics);
    });
    // Stored order-book depth plus per-rank prices for ranked items. Fetched on
    // demand by the order dialog and expandable home-table rows.
    server.getJson('orders/:url_name', async (req: Request): Promise<any> => {
        const url_name = req.params.url_name;
        return m.getOrderBook(url_name);
    });
    // Star Chart: planets → nodes ranked by expected plat/run (WFCD drop chances
    // joined with live market prices). Cached like the other aggregate views.
    server.getJsonCache('drops/map', async (req: Request): Promise<any> => {
        return m.getDropsMap();
    });
    // Drop-locations dialog: where a single item drops (missions + relics).
    server.getJsonCache('drops/item/:name', async (req: Request): Promise<any> => {
        const name = req.params.name;
        return m.getItemDrops(name);
    });
    // Refreshes the WFCD drop-data backup in Mongo (protected: triggers a real fetch).
    server.getJsonProtected('build_drops', async (req: Request): Promise<any> => {
        return m.syncDrops();
    });
    // Mission hub: every drop source with node facts + best plat/run.
    server.getJsonCache('missions', async (req: Request): Promise<any> => {
        return m.getMissionList();
    });
    // Mission detail: one node/activity — reward table, facts, freshness.
    server.getJsonCache('mission/:slug', async (req: Request): Promise<any> => {
        const slug = String(req.params.slug || '');
        // Whitelist the slug: the cache key is req.originalUrl, so reject junk.
        if (!/^[a-z0-9-]+$/.test(slug)) return null;
        return m.getMissionDetail(slug, () => server.readShared('drops/map', () => m.getDropsMap()));
    });
    // Refreshes the node-metadata backup in Mongo (protected: triggers a real fetch).
    server.getJsonProtected('build_nodes', async (req: Request): Promise<any> => {
        return m.syncNodes();
    });
    server.getJson('price_history/:url_name', async (req: Request): Promise<any> => {
        const url_name = req.params.url_name;
        const results = await m.getPriceHistory(url_name);
        return results;
    });
    // Cross-item analytics feed (Screener, Top Movers, Volatility, Buy/Sell
    // timing, Vault Spikes). One document per item joined with its daily price
    // history - cached like the other aggregate views.
    server.getJsonCache('market_analytics', async (req: Request): Promise<any> => {
        return m.getMarketAnalytics();
    });
    // Endo Exchange (mod flipping): every rank-able mod with a stored per-rank
    // flip ladder, for the endo->plat tool. Cached like the other aggregates;
    // the client (useEndoValue) computes best buy-rank / profit / plat-per-endo.
    server.getJsonCache('endo_flip', async (req: Request): Promise<any> => {
        return m.getEndoFlip();
    });
    // Baro Ki'Teer: when he comes, what he sells and whether it is worth its ducats. A minute of cache: the page has
    // to show his wares as soon as he arrives.
    const BARO_CACHE_SECONDS = 60;
    // '' is the key of the home route, whose address is only the slash that readShared puts first.
    const baro = new BaroService(webSources(() => server.readShared('', () => m.getItemsDatabaseServer())));
    server.getJsonCache('baro', async (_req: Request): Promise<any> => {
        return baro.board();
    }, BARO_CACHE_SECONDS);
    // One item: its price, every visit that brought it, and how its price moved around them.
    server.getJsonCache('baro/:slug', async (req: Request): Promise<any> => {
        const slug = String(req.params.slug || '');
        // Whitelist the slug: the cache key is req.originalUrl, so reject junk.
        if (!/^[a-z0-9_-]+$/.test(slug)) return null;
        return baro.item(slug);
    }, BARO_CACHE_SECONDS);
    // Riven fair-value page: weapon picker list + one weapon's auction corpus.
    server.getJsonCache('riven_weapons', async (req: Request): Promise<any> => {
        const weapons = await m.getRivenWeaponsList();
        return { weapons };
    });
    server.getJson('riven_value/:weapon', async (req: Request): Promise<any> => {
        const weapon = req.params.weapon;
        const results = await m.getRivenValueData(weapon);
        return results || { url_name: weapon, items: [] };
    });

    // --- Web Push price alerts (Spec B) ---
    // Anonymous per-device subscriptions + a background evaluator that pushes when
    // a watched item crosses a threshold (tab closed). No accounts. Disabled unless
    // VAPID keys are set. See services/PushAlertService.
    const pushAlerts = new PushAlertService(serverConfig.port);
    const pushSubs = pushAlerts.subscriptions();
    // Public VAPID key the browser needs to create a PushSubscription (+ whether
    // the feature is on at all, so the UI can degrade to foreground-only).
    server.getJson('push/public-key', async (_req: Request): Promise<any> => {
        return { key: pushAlerts.getPublicKey(), enabled: pushAlerts.isEnabled() };
    });
    // Create/update this device's subscription + alert thresholds. Validated in the
    // handler (Express.postJson's validation branch never sends a response).
    server.postJson('push/subscribe', async (req: Request): Promise<any> => {
        const parsed = parseSubscribeBody(req.body);
        if ('error' in parsed) return { error: parsed.error };
        // Optional: a signed-in device tags its subscription with its uid so the
        // user can see which of their devices are subscribed. Never required —
        // anonymous subscriptions keep working exactly as before, and a bad
        // token is ignored rather than failing the subscribe.
        const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken : '';
        if (idToken && firebaseAuth.isEnabled()) {
            const verified = await firebaseAuth.verify(idToken).catch(() => null);
            if (verified) parsed.value.uid = verified.uid;
        }
        const doc = await pushSubs.upsert(parsed.value);
        return { ok: true, count: doc.alerts.length };
    });
    server.postJson('push/unsubscribe', async (req: Request): Promise<any> => {
        const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : '';
        if (!deviceId) return { error: 'deviceId required' };
        await pushSubs.remove(deviceId);
        return { ok: true };
    });

    // Foundry tracker: the mastery/build catalogue (every masterable item, its
    // components and the aggregated resource requirements). One big, static-ish
    // payload — cached like the other aggregates; the per-user progress on top
    // of it lives in the account document, never here.
    server.getJsonCache('foundry/catalogue', async (_req: Request): Promise<any> => {
        return m.getFoundryCatalogue();
    });
    // Rebuilds the Foundry catalogue from WFCD (protected: triggers a real fetch).
    server.getJsonProtected('build_foundry', async (_req: Request): Promise<any> => {
        return m.syncFoundry();
    });

    // --- Tenno accounts (Firebase Auth: magic link + Google) ---
    // Optional sign-in that turns the local-first tools (watchlist, vault,
    // farming goals, trade ledger) into cloud-synced ones. Every route below is
    // UNCACHED and per-user (see Express.getJsonAuth / postJsonAuth); the whole
    // feature stays off unless FIREBASE_PROJECT_ID is set, exactly like Web Push
    // stays off without VAPID keys. See services/firebaseToken.
    const users = new UserDataService();
    // Public: lets the client decide whether to load the Firebase SDK at all.
    server.getJson('auth/config', async (_req: Request): Promise<any> => {
        return { enabled: firebaseAuth.isEnabled(), projectId: firebaseAuth.getProjectId() };
    });
    // The whole account payload in one read — every account page renders from it.
    server.getJsonAuth('me', async (req: AuthedRequest): Promise<any> => {
        const locale = typeof req.query.locale === 'string' ? req.query.locale : undefined;
        const doc = await users.getOrCreate(req.user, locale);
        return { ok: true, user: doc };
    });
    // Replace ONE section (watchlist | vault | goals | trades | settings).
    server.postJsonAuth('me/sync', async (req: AuthedRequest): Promise<any> => {
        const section = req.body?.section;
        if (!isSection(section)) return { error: 'unknown section' };
        const base = typeof req.body?.base === 'string' ? req.body.base : undefined;
        const { updatedAt, kept } = await users.saveSection(req.user, section, req.body?.value, base);
        return { ok: true, section, updatedAt, ...(kept ? { kept } : {}) };
    });
    // First sign-in on a device: union the local snapshot with the stored copy
    // (newest wins per entry, never destructive). See services/userMerge.
    server.postJsonAuth('me/merge', async (req: AuthedRequest): Promise<any> => {
        const locale = typeof req.body?.locale === 'string' ? req.body.locale : undefined;
        const doc = await users.merge(req.user, req.body?.data, locale);
        return { ok: true, user: doc };
    });
    server.postJsonAuth('me/profile', async (req: AuthedRequest): Promise<any> => {
        const doc = await users.saveProfile(req.user, {
            displayName: req.body?.displayName,
            locale: req.body?.locale,
        });
        return { ok: true, user: doc };
    });
    // --- Paid ad removal (PayPal, NOWPayments) and its extras ---
    // Each method is off without its values, like Web Push without VAPID keys.
    const paypal = paypalConfigFromEnv();
    const nowpayments = nowpaymentsConfigFromEnv(`${apiOrigin()}/payments/nowpayments/webhook`);
    const gateways = {
        paypal: paypal && new PaypalClient(paypal),
        crypto: nowpayments && new NowpaymentsClient(nowpayments),
    };
    const adFree = new AdFreeService(new AdFreeStore(), gateways, {
        siteUrl: process.env.SITE_URL || 'https://tennoledger.com',
        adsSince: process.env.ADS_LIVE_SINCE,
    });
    const isSupporter = (uid: string) => adFree.isActive(uid);
    const apiKeys = new ApiKeys();
    const alerts = new AlertDispatcher(() => pushAlerts.fetchPriceMap(), adFree);
    const feedback = new SiteFeedback();
    // Data-deletion request: drops everything stored for the account.
    server.postJsonAuth('me/delete', async (req: AuthedRequest): Promise<any> => {
        const { uid } = req.user;
        await Promise.all([apiKeys.removeAll(uid), alerts.removeAccount(uid), removeAllChats(uid), feedback.removeAccount(uid)]);
        await users.remove(uid);
        return { ok: true };
    });

    void ensureAccountIndexes();
    mountAccountRoutes(server, { users, keys: apiKeys, alerts, feedback, isSupporter });
    // `/v1` (REST), `/v1/openapi.json` and `/mcp`: what the site computes, for
    // programs and AI clients. Everything they offer is in services/publicApi/registry.ts.
    mountPublicApi(server.getApp(), {
        reads: new LoopbackReads(`http://127.0.0.1:${serverConfig.port}`),
        pages: new SitePages(),
        keys: apiKeys,
        verifySession: (token) => firebaseAuth.verify(token),
        isSupporter,
    });

    // The paid period: see above `apiKeys`.
    server.getJsonAuth('me/ad-free', async (req: AuthedRequest): Promise<any> => adFree.summary(req.user.uid));
    server.postJsonAuth('me/ad-free/checkout', async (req: AuthedRequest): Promise<any> => {
        return adFree.checkout(req.user.uid, req.body, sanitizeLocale(req.body?.locale));
    });
    server.postJsonAuth('me/ad-free/confirm', async (req: AuthedRequest): Promise<any> => {
        return adFree.confirm(req.user.uid, req.body?.orderId, req.body?.paymentId);
    });
    server.postWebhook('payments/paypal/webhook', (headers, rawBody) => adFree.webhook(headers, rawBody));
    server.postWebhook('payments/nowpayments/webhook', (headers, rawBody) => adFree.cryptoWebhook(headers, rawBody));

    // Keep the heavy aggregate routes permanently warm so their stale copy never
    // ages out — otherwise a cold ~20s recompute reaches Cloudflare and times out
    // to a 502. See services/CacheWarmer.ts.
    startCacheWarmer(serverConfig.port);

    // Evaluate alerts periodically (after the cache warmer has primed analytics).
    const everyMs = Number(process.env.PUSH_EVAL_INTERVAL_MS) || 90000;
    pushAlerts.startInterval(everyMs);
    // The channels of the accounts: email, webhook, Discord, Telegram and RSS.
    void telegram.start();
    alerts.start(everyMs);
}

main();
