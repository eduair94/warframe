import './env';
import * as http from 'http';
import { Server, Socket } from 'socket.io';
import WebSocket from 'ws';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { MongooseServer } from './database';
import { reportFatal, startErrorReporting } from './services/ErrorReporting';
import WarframeUndici from './warframe-undici';
import { ItemService } from './services/ItemService';
import { PriceHistoryService } from './services/PriceHistoryService';
import { readWfmProxyUrl } from './services/WfmProxy';
import { wfmRateLimiter } from './services/WfmRateLimiter';
import { readLiveConfig } from './services/live/LiveConfig';
import { LiveStore } from './services/live/LiveStore';
import { FairValueService } from './services/live/FairValueService';
import { SubscriptionManager } from './services/live/SubscriptionManager';
import { HotPoller } from './services/live/HotPoller';
import { LiveGateway, LIVE_SOURCE_STALE_AFTER_MS } from './services/live/LiveGateway';
import { LiveUpdate, LiveBook } from './services/live/LiveTypes';
import {
  WfmNewOrders,
  subscribeNewOrdersMsg,
  WFM_SOCKET_URL,
  WFM_SUBPROTOCOL,
  WFM_SOCKET_USER_AGENT,
  wfmSocketReconnectDelayMs,
} from './services/live/WfmNewOrders';

startErrorReporting('live');

async function main() {
  const cfg = readLiveConfig(process.env);
  console.log('[live] starting', { port: cfg.port, feedMode: cfg.feedMode });
  await MongooseServer.startConnectionPromise();

  if (cfg.feedMode === 'off') {
    console.log('[live] LIVE_FEED_MODE=off — feed disabled, health-only server');
  }

  // --- domain services reusing the proven stack ---
  const wf = new WarframeUndici({ useProxies: process.env.PROXY_LESS !== 'true' });
  const itemService = new ItemService();
  // WarframeUndici already registers the price-history collection (BaseWarframeClient
  // exposes it as `dbPriceHistory`); reuse it rather than re-registering the model.
  const priceHistory = new PriceHistoryService((wf as any).dbPriceHistory);

  const store = new LiveStore(cfg.platform);
  const fairValue = new FairValueService({
    getItems: (urls) => itemService.getItemsByUrlNames(urls),
    getHistory: (url) => priceHistory.getHistory(url),
  });
  const subs = new SubscriptionManager({
    maxSubscriptions: cfg.maxSubscriptions,
    hotFloor: cfg.hotFloorList,
  });

  // Poller is the shippable source. BaseWarframeClient.getItemOrders(url) already
  // delegates to MarketService.getItemOrders and returns { payload: { orders } }.
  const poller = new HotPoller({
    intervalMs: cfg.pollIntervalMs,
    concurrency: cfg.pollConcurrency,
    fetchOrders: async (url) => {
      const res: any = await (wf as any).getItemOrders(url);
      return (res && res.payload && res.payload.orders) || [];
    },
  });

  // Mounted on a custom path (default /live-io) that the Nuxt app proxies
  // same-origin (nuxt.config routeRules) — so the browser never opens a
  // cross-origin / mixed-content socket to this port.
  const io = new Server({ path: cfg.socketPath, cors: { origin: cfg.corsOrigin } });

  const gateway = new LiveGateway({
    feed: poller,
    store, fairValue, subs,
    config: {
      halfVolume: cfg.fvHalfVolume,
      baseBandPct: cfg.baseBandPct,
      maxBandPct: cfg.maxBandPct,
      confMin: cfg.confMin,
      thinVolume: cfg.thinVolume,
    },
    broadcast: (url: string, u: LiveUpdate) => io.to(`item:${url}`).emit('update', u),
    writeThrough: (url: string, book: LiveBook) => writeThrough(itemService, url, book).catch(() => {}),
    onStatus: () => publishSourceStatus(),
  });

  // --- wf.market live socket: global new-orders firehose -> market pulse ---
  // One persistent connection through the same fixed egress as every other
  // warframe.market call (WFM_PROXY_URL). Failed or short-lived connections back
  // off exponentially and wait out an open REST breaker: a fixed 4 s retry used
  // to hammer the socket from the challenged API host all day.
  const itemById = new Map<string, { url_name?: string; item_name?: string; thumb?: string }>();
  const newOrders = new WfmNewOrders({ resolveItem: (id) => itemById.get(id) || null });
  let wfmUp = false;
  let wfmReconnecting = false;
  let wfmFailures = 0;
  let wfmOpenedAt = 0;
  let lastSourceStatus = '';

  function sourceStatus(): { books: boolean; orders: boolean } {
    const lastMessage = newOrders.getPulse().updatedAt;
    return {
      books: gateway.health().feedUp,
      // A reopened socket must receive new data before replaying its old pulse.
      orders: wfmUp && lastMessage > 0 && lastMessage >= wfmOpenedAt
        && Date.now() >= lastMessage && Date.now() - lastMessage <= LIVE_SOURCE_STALE_AFTER_MS,
    };
  }
  function publishSourceStatus(): void {
    const status = sourceStatus();
    const key = JSON.stringify(status);
    if (key === lastSourceStatus) return;
    lastSourceStatus = key;
    io.emit('source-status', status);
  }

  async function loadItemIndex(): Promise<void> {
    try {
      const all = (await itemService.getAllItems()) as any[];
      itemById.clear();
      for (const it of all) {
        if (it && it.id) {
          itemById.set(String(it.id), { url_name: it.url_name, item_name: it.item_name, thumb: it.thumb });
        }
      }
    } catch (e: any) {
      console.error('[live] item index load failed', e?.message);
    }
  }

  function scheduleWfmReconnect(): void {
    if (wfmReconnecting) return;
    wfmReconnecting = true;
    // A connection that stayed up for a minute was healthy; a shorter one is a failure.
    if (wfmOpenedAt && Date.now() - wfmOpenedAt >= 60_000) wfmFailures = 0;
    wfmOpenedAt = 0;
    const delay = Math.max(wfmSocketReconnectDelayMs(wfmFailures++), wfmRateLimiter.blockedUntilMs() - Date.now());
    console.warn(`[live] wfm socket down - reconnecting in ${Math.round(delay / 1000)}s`);
    setTimeout(() => { wfmReconnecting = false; connectWfmSocket(); }, delay);
  }
  async function connectWfmSocket(): Promise<void> {
    if (cfg.feedMode === 'off' || !cfg.newOrders) return;
    let proxy = readWfmProxyUrl();
    if (!proxy) {
      try { proxy = await (wf as any).getHttpService().getProxyManager().getProxy(); } catch {}
    }
    const opts: WebSocket.ClientOptions = { headers: { 'User-Agent': WFM_SOCKET_USER_AGENT } };
    if (proxy) opts.agent = proxy.startsWith('socks') ? new SocksProxyAgent(proxy) : new HttpsProxyAgent(String(proxy));
    const ws = new WebSocket(WFM_SOCKET_URL, [WFM_SUBPROTOCOL], opts);
    ws.on('open', () => {
      wfmUp = true;
      wfmOpenedAt = Date.now();
      publishSourceStatus();
      ws.send(subscribeNewOrdersMsg(cfg.platform));
      console.log('[live] wfm socket open (newOrders)');
    });
    ws.on('message', (d: WebSocket.RawData) => {
      newOrders.ingest(d.toString());
      publishSourceStatus();
    });
    ws.on('close', () => { wfmUp = false; publishSourceStatus(); scheduleWfmReconnect(); });
    ws.on('error', (e: Error) => {
      wfmUp = false;
      publishSourceStatus();
      console.warn('[live] wfm socket error:', e.message);
      try { ws.terminate(); } catch {}
    });
  }

  io.on('connection', (socket: Socket) => {
    socket.emit('source-status', sourceStatus());
    if (cfg.newOrders) socket.emit('pulse', newOrders.getPulse());
    socket.on('subscribe', (msg: { url_name?: string }) => {
      const url = (msg && msg.url_name || '').toString();
      if (!url) return;
      socket.join(`item:${url}`);
      const current = gateway.handleSubscribe(url);
      if (current) socket.emit('update', current);
      // Fire-and-forget FV warm-up so the next poll tick has a real baseline
      // instead of falling back to `hold` for up to fvRefreshMs.
      fairValue.load([url]).catch(() => {});
    });
    socket.on('unsubscribe', (msg: { url_name?: string }) => {
      const url = (msg && msg.url_name || '').toString();
      if (!url) return;
      socket.leave(`item:${url}`);
      gateway.handleUnsubscribe(url);
    });
  });

  // Health endpoint on the same http server.
  const httpServer = http.createServer((req, res) => {
    if (req.url && req.url.startsWith('/health')) {
      const pulse = newOrders.getPulse();
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({
        ...gateway.health(),
        sources: sourceStatus(),
        wfmSocket: wfmUp,
        online: pulse.online,
        onlineUpdatedAt: pulse.onlineUpdatedAt,
        ordersPerMin: pulse.ordersPerMin,
      }));
      return;
    }
    res.statusCode = 404;
    res.end('not found');
  });
  io.attach(httpServer);
  httpServer.listen(cfg.port, () => console.log(`[live] listening on ${cfg.port}`));

  // Prime + periodically refresh the fair-value baseline for the live set (and the
  // itemId->item index the new-orders ticker resolves against).
  const refresh = async () => {
    try { await fairValue.load(subs.liveSet()); } catch (e: any) { console.error('[live] FV refresh failed', e?.message); }
    if (cfg.newOrders) loadItemIndex();
  };
  await refresh();
  setInterval(refresh, cfg.fvRefreshMs);

  // wf.market live socket + market-pulse broadcast to every connected client.
  if (cfg.newOrders && cfg.feedMode !== 'off') {
    await loadItemIndex();
    connectWfmSocket();
  }

  setInterval(() => {
    publishSourceStatus();
    if (cfg.newOrders && cfg.feedMode !== 'off') io.emit('pulse', newOrders.getPulse());
  }, 2000);

  if (cfg.feedMode !== 'off') await gateway.start();
}

async function writeThrough(itemService: ItemService, url: string, book: LiveBook): Promise<void> {
  if (!book || (book.bestBuy <= 0 && book.bestSell <= 0)) return;
  // getAnUpdateEntry replaces the whole `market` subdoc wholesale, so read the
  // current item first and merge — otherwise volume/avg_price/last_completed
  // (populated by the daily sync) get clobbered on every live tick.
  const current = await itemService.getItemByUrlName(url);
  if (!current) return; // never inject a partial item doc for an unknown url_name
  const prevMarket = (current && (current as any).market) || {};
  await itemService.saveItemByUrlName(url, {
    market: {
      ...prevMarket,
      buy: book.bestBuy,
      sell: book.bestSell,
      buyAvg: Math.round(book.buyAvg),
      sellAvg: Math.round(book.sellAvg),
    },
    priceUpdate: new Date(book.updatedAt),
  } as any);
}

main().catch(async (e) => {
  console.error('[live] fatal', e);
  await reportFatal(e);
  process.exit(1);
});
