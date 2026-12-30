/**
 * One relic or one mission is a part of a board that is already built and cached. Reading it must not build the
 * board again: that took 2 to 7 s for each page nobody had opened lately.
 */
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import http from 'http';
import type { AddressInfo } from 'net';

jest.mock('../utils', () => ({ bError: (error: string) => ({ error }) }));
jest.mock('./firebaseToken', () => ({ firebaseAuth: { isEnabled: () => false } }));
jest.mock('../database');
jest.mock('../Express/Proxies');
jest.mock('../anti-detection');

import Express from '../Express/Express';
import { BaseWarframeClient } from './BaseWarframeClient';
import { DropService } from './DropService';

const get = (port: number, path: string) =>
  new Promise<any>((resolve, reject) =>
    http
      .get({ host: '127.0.0.1', port, path }, (res) => {
        let body = '';
        res.on('data', (d) => (body += d));
        res.on('end', () => resolve(JSON.parse(body)));
      })
      .on('error', reject),
  );

describe('a part of a cached board', () => {
  const build = jest.fn(async (): Promise<any> => ({ relics: [{ url_name: 'axi_a5_relic', price: 7 }, { url_name: 'axi_a6_relic', price: 9 }] }));
  const findRelicByUrlName = async (name: string) => (name.startsWith('axi') ? { relicName: name } : null);
  const { getRelicEv, getMissionDetail } = BaseWarframeClient.prototype;
  const brokenBuild = async (): Promise<any> => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    throw new Error('database down');
  };
  let listener: http.Server;
  let port = 0;

  beforeAll(async () => {
    const server = new Express(0, '/');
    server.getJsonCache('board_under_test', build);
    server.getJsonCache('row_under_test/:name', async (req) =>
      getRelicEv.call({ relicService: { findRelicByUrlName } } as any, String(req.params.name), async () => (await server.readShared('board_under_test', build)).relics),
    );
    server.getJsonCache('broken_board', brokenBuild);
    server.getJsonCache('row_of_broken/:name', async () => (await server.readShared<any>('broken_board', brokenBuild)).relics ?? null);
    listener = http.createServer(server.getApp());
    await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', resolve));
    port = (listener.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((resolve) => listener.close(() => resolve())));

  it('is read from the copy the board route keeps, found or not', async () => {
    const board = await get(port, '/board_under_test');
    expect(await get(port, '/row_under_test/axi_a6_relic')).toEqual(board.relics[1]);
    expect(await get(port, '/row_under_test/not_a_relic')).toBeNull();
    expect(await get(port, '/row_under_test/another_wrong_one')).toBeNull();
    expect(build).toHaveBeenCalledTimes(1);
  });

  it('fails like the board when it joins a build that fails, and does not say "not found"', async () => {
    const [board, row] = await Promise.all([get(port, '/broken_board'), get(port, '/row_of_broken/axi_a6_relic')]);
    expect(board).toEqual({ error: 'database down' });
    expect(row).toEqual({ error: 'database down' });
  });

  it('a wrong name does not read the board', async () => {
    const readBoard = jest.fn(async () => []);
    expect(await getRelicEv.call({ relicService: { findRelicByUrlName } } as any, 'not_a_relic', readBoard)).toBeNull();
    expect(readBoard).not.toHaveBeenCalled();
  });

  it('finds a mission in the map it is given, without building the map', async () => {
    const getDropsMap = jest.fn();
    const client = { dropService: { getDropsMap }, missionService: { getNodesIndex: async () => [] } } as any;
    const map = { planets: [{ planet: 'Earth', nodes: [{ location: 'Gaia', gameMode: 'Defense', isEvent: false, rotations: [], value: 3 }] }] } as any;
    expect((await getMissionDetail.call(client, 'earth-gaia', async () => map))?.bestValue).toBe(3);
    expect(await getMissionDetail.call(client, 'earth-nowhere', async () => map)).toBeNull();
    expect(getDropsMap).not.toHaveBeenCalled();
  });
});

describe('the flat drop index', () => {
  const entries = [{ item: 'Forma Blueprint' }];
  const service = (findEntry: any) => new DropService({ findEntry, getAnUpdateEntry: async () => null } as any, {} as any);

  it('is read once for readers that arrive together and for the next ones', async () => {
    const findEntry = jest.fn(async () => ({ entries }));
    const drops = service(findEntry) as any;
    const [a, b] = await Promise.all([drops.loadIndex(), drops.loadIndex()]);
    expect(a).toBe(b);
    expect(await drops.loadIndex()).toEqual({ entries, source: 'db' });
    expect(findEntry).toHaveBeenCalledTimes(1);
  });

  it('does not keep a failed read, and is read again when its time is over', async () => {
    const findEntry = jest.fn<() => Promise<any>>().mockRejectedValueOnce(new Error('database down')).mockResolvedValue({ entries });
    const drops = service(findEntry) as any;
    await expect(drops.loadIndex()).rejects.toThrow('database down');
    await drops.loadIndex();
    expect(findEntry).toHaveBeenCalledTimes(2);
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 6 * 60_000);
    await drops.loadIndex();
    now.mockRestore();
    expect(findEntry).toHaveBeenCalledTimes(3);
  });
});
