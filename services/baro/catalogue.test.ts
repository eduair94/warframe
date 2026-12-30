import { describe, expect, it } from '@jest/globals';
import history from './history.json';
import { knownPaths, pastWith, slugsOnSale } from './catalogue';
import type { TraderVisit } from './worldState';

const visit = (wares: TraderVisit['wares']): TraderVisit => ({
  date: '2027-01-08', startsAt: '2027-01-08T14:00:00.000Z', endsAt: '2027-01-10T14:00:00.000Z', node: 'PlutoHUB', wares,
});
const primedFlow = history.items.find((item) => item.slug === 'primed_flow')!;

describe('the history file', () => {
  it('has one entry per slug, visits in order and every index inside the list', () => {
    expect(new Set(history.items.map((item) => item.slug)).size).toBe(history.items.length);
    expect([...history.visits].sort()).toEqual(history.visits);
    for (const item of history.items) for (const index of item.visits) expect(history.visits[index]).toBeDefined();
  });
});

describe('the past with the recorded visits', () => {
  it('adds the visit to an item known by its path, with the cost of that day', () => {
    const past = pastWith([visit([{ path: primedFlow.path!, ducats: 360, credits: 1 }])]);
    const item = past.items.get('primed_flow')!;
    expect(item.soldOn[item.soldOn.length - 1]).toBe('2027-01-08');
    expect(item).toMatchObject({ ducats: 360, credits: 1, name: 'Primed Flow' });
    expect(past.visits[past.visits.length - 1]).toBe('2027-01-08');
  });

  it('knows an item by its name when its path is new', () => {
    const past = pastWith([visit([{ path: '/Lotus/Moved/Flow', ducats: 350, credits: 1, name: 'Primed Flow' }])]);
    expect(past.items.get('primed_flow')!.soldOn).toContain('2027-01-08');
    expect(past.items.size).toBe(history.items.length);
  });

  it('takes in an item he never sold before', () => {
    const past = pastWith([visit([{ path: '/Lotus/Upgrades/Mods/Rifle/NewMod', ducats: 300, credits: 5, name: "Primed Baro's Test" }])]);
    expect(past.items.get('primed_baros_test')).toEqual({
      slug: 'primed_baros_test', name: "Primed Baro's Test", kind: 'mod', ducats: 300, credits: 5, soldOn: ['2027-01-08'],
    });
  });

  it('does not count a visit whose wares are not known, nor one twice', () => {
    expect(pastWith([visit([])]).visits).toEqual(history.visits);
    const last = history.visits[history.visits.length - 1];
    const again = pastWith([{ ...visit([{ path: primedFlow.path!, ducats: 1, credits: 1 }]), date: last }]);
    expect(again.visits).toHaveLength(history.visits.length);
  });

  it('starts from the file each time', () => {
    pastWith([visit([{ path: primedFlow.path!, ducats: 1, credits: 1 }])]);
    expect(pastWith([]).items.get('primed_flow')).toMatchObject({ ducats: primedFlow.ducats });
    expect(knownPaths.has(primedFlow.path!.toLowerCase())).toBe(true);
  });
});

describe('what he sells right now', () => {
  const here = visit([{ path: primedFlow.path!, ducats: 350, credits: 1 }]);

  it('is the list of the visit going on, and nothing before or after it', () => {
    expect(slugsOnSale([here], Date.parse('2027-01-09T00:00:00Z'))).toEqual(['primed_flow']);
    expect(slugsOnSale([here], Date.parse('2027-01-08T13:59:00Z'))).toEqual([]);
    expect(slugsOnSale([here], Date.parse('2027-01-10T14:00:00Z'))).toEqual([]);
    expect(slugsOnSale([], Date.now())).toEqual([]);
  });
});
