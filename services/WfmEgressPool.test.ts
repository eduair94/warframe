/**
 * @fileoverview WfmEgressPool: lane parsing, headroom choice, quarantine
 */

import { describe, it, expect } from '@jest/globals';
import { WfmEgressPool, createWfmEgressPool, parseLanes } from './WfmEgressPool';

const LANES = [
  { id: 'a', url: 'http://127.0.0.1:1' },
  { id: 'b', url: 'http://127.0.0.1:2' },
];

/** Deterministic clock + sleep: `sleep` advances the clock. */
function clock(start = 1_000_000) {
  let now = start;
  return {
    now: () => now,
    sleep: async (ms: number) => { now += ms; },
    advance: (ms: number) => { now += ms; },
  };
}

function pool(overrides: Partial<ConstructorParameters<typeof WfmEgressPool>[1]> = {}) {
  const c = clock();
  const built = new WfmEgressPool(LANES, {
    laneRps: 1,
    now: c.now,
    sleep: c.sleep,
    log: () => {},
    ...overrides,
  });
  return { built, c };
}

describe('parseLanes', () => {
  it('keeps names, numbers unnamed lanes and normalizes socks5', () => {
    expect(parseLanes('home=socks5://127.0.0.1:27030,http://h:1'))
      .toEqual([
        { id: 'home', url: 'socks5h://127.0.0.1:27030' },
        { id: 'lane2', url: 'http://h:1/' },
      ]);
  });

  it('rejects paths, queries and empty input', () => {
    expect(parseLanes(undefined)).toEqual([]);
    expect(() => parseLanes('http://h:1/path')).toThrow(/bare proxy URL/);
    expect(() => parseLanes('http://h:1?x=1')).toThrow(/bare proxy URL/);
  });
});

describe('WfmEgressPool', () => {
  it('alternates lanes round-robin while both are fresh', async () => {
    const { built } = pool();
    const one = await built.lease();
    const two = await built.lease();
    expect([one.lane.id, two.lane.id]).toEqual(['a', 'b']);
    one.release('success');
    two.release('success');
  });

  it('spreads sequential requests instead of reusing the first lane', async () => {
    const { built } = pool();
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      const lease = await built.lease();
      seen.push(lease.lane.id);
      lease.release('success');
      // Real callers await the response, which takes longer than one slot.
      (built as any).lanes.forEach((lane: any) => lane.limiter.pauseFor(0));
    }
    expect(seen).toEqual(['a', 'b', 'a', 'b']);
  });

  it('skips a lane that is far behind', async () => {
    const { built } = pool();
    // Five requests already in flight on lane a; lane b is idle and wins.
    const held = [];
    for (let i = 0; i < 5; i++) held.push(await built.lease());
    const next = await built.lease();
    expect(next.lane.id).toBe('b');
    for (const lease of [...held, next]) lease.release('success');
  });

  it('quarantines a challenged lane and keeps serving from the other', async () => {
    const { built } = pool({ challengeQuarantineMs: 60_000 });
    const first = await built.lease();
    first.release('challenge');
    expect(built.healthyCount()).toBe(1);

    const second = await built.lease();
    expect(second.lane.id).toBe('b');
    second.release('success');
  });

  it('waits out the quarantine and half-opens a lane when all are down', async () => {
    const { built, c } = pool({ challengeQuarantineMs: 60_000 });
    (await built.lease()).release('challenge');
    const second = await built.lease();
    second.release('challenge');
    expect(built.healthyCount()).toBe(0);

    const lease = built.lease();
    await Promise.resolve();
    c.advance(60_001);
    const reopened = await lease;
    expect(built.healthyCount()).toBeGreaterThan(0);
    reopened.release('success');
  });

  it('quarantines only after the transport failure limit', async () => {
    const c = clock();
    const built = new WfmEgressPool([LANES[0]!], {
      laneRps: 1, failureLimit: 2, failureQuarantineMs: 60_000,
      now: c.now, sleep: c.sleep, log: () => {},
    });
    (await built.lease()).release('transport');
    expect(built.healthyCount()).toBe(1);
    (await built.lease()).release('transport');
    expect(built.healthyCount()).toBe(0);
  });

  it('releases a lease only once', async () => {
    const { built } = pool();
    const lease = await built.lease();
    lease.release('success');
    lease.release('success');
    expect(built.snapshot().find((lane) => lane.id === lease.lane.id)!.inFlight).toBe(0);
    expect(built.snapshot().find((lane) => lane.id === lease.lane.id)!.ok).toBe(1);
  });

  it('reports credential-free labels', async () => {
    const built = new WfmEgressPool(
      [{ id: 'x', url: 'http://user:secret@10.0.0.1:8800' }],
      { laneRps: 1, now: clock().now, sleep: clock().sleep, log: () => {} }
    );
    expect(built.snapshot()[0]!.egress).toBe('http://10.0.0.1:8800');
  });
});

describe('createWfmEgressPool', () => {
  it('returns null with nothing configured, even with a single egress', () => {
    expect(createWfmEgressPool({})).toBeNull();
    expect(createWfmEgressPool({ WFM_PROXY_URL: 'socks5://127.0.0.1:27030' })).toBeNull();
  });

  it('appends the current egress as the last lane', () => {
    const built = createWfmEgressPool({ WFM_LANE_PROXIES: 'ip=http://10.0.0.9:1', WFM_PROXY_URL: 'socks5://127.0.0.1:27030' });
    expect(built!.snapshot().map((lane) => lane.id)).toEqual(['ip', 'home']);
  });

  it('fills lanes from the InstantProxies lists when asked', () => {
    const built = createWfmEgressPool({
      WFM_LANE_INSTANTPROXIES: 'true',
      WFM_LANE_TARGET: '3',
      INSTANTPROXIES_USER: 'u1',
      INSTANTPROXIES_PASS: 'p1',
      INSTANTPROXIES_SEATTLE: '192.0.2.1:8800',
      INSTANTPROXIES2_USER: 'u2',
      INSTANTPROXIES2_PASS: 'p2',
      INSTANTPROXIES2_LIST: '198.51.100.1:8800,198.51.100.2:8800,198.51.100.3:8800',
    });
    const lanes = built!.snapshot();
    expect(lanes).toHaveLength(3);
    expect(lanes.map((lane) => lane.egress)).toEqual(['http://192.0.2.1:8800', 'http://198.51.100.1:8800', 'http://198.51.100.2:8800']);
  });
});
