import { describe, expect, it } from 'vitest';
import { newRun, runAfterMatch, runPick } from '../../../src/game/run';
import { createBonusRunStore, type StoredRun } from '../../../src/storage/bonus-run';
import { FULL_SETS } from '../sim/support/strength-run';
import { KEYS } from '../../../src/storage/keys';
import type { KeyValueStore } from '../../../src/storage/kv-repository';

function memoryKv(full = false) {
  const map = new Map<string, string>();
  return { map, kv: { get: (k: string) => map.get(k) ?? null, set: (k: string, v: string) => { if (full) throw new Error('full'); map.set(k, v); }, remove: (k: string) => { map.delete(k); } } as unknown as KeyValueStore };
}
/** A run after one win, at the cards. */
const atCards = (): StoredRun => ({ run: runAfterMatch(newRun(9), true), last: { end: 'won', score: [5, 2] }, before: 3, gold: 5, xp: 17, cards: { gold: 0, xp: 0 } });

describe('the stored Bonus Run (#2976)', () => {
  it('reads a run from before the pay was kept as one that paid nothing yet, and a broken sum too: it never costs the run', () => {
    const { kv, map } = memoryKv(), store = createBonusRunStore(kv);
    store.put('p1', atCards());
    const doc = JSON.parse(map.get(KEYS.bonusRun)!) as { runs: Record<string, unknown>[] };
    delete doc.runs[0]!.gold; delete doc.runs[0]!.xp; map.set(KEYS.bonusRun, JSON.stringify(doc));
    expect(store.get('p1')).toEqual({ ...atCards(), gold: 0, xp: 0 });
    Object.assign(doc.runs[0]!, { gold: -1, xp: 'x' }); map.set(KEYS.bonusRun, JSON.stringify(doc));
    expect(store.get('p1')).toEqual({ ...atCards(), gold: 0, xp: 0 });
    doc.runs[0]!.xp = 17; map.set(KEYS.bonusRun, JSON.stringify(doc));
    expect(store.get('p1')).toEqual({ ...atCards(), gold: 0, xp: 17 });
  });
  it('gives back what was stored, for each profile its own', () => {
    const { kv, map } = memoryKv(), store = createBonusRunStore(kv), a = atCards(), b: StoredRun = { run: newRun(4), last: null, before: 0, gold: 0, xp: 0, cards: { gold: 0, xp: 0 } };
    expect(store.get('p1')).toBeNull();
    expect(store.put('p1', a)).toBe(true); expect(store.put('p2', b)).toBe(true);
    expect(createBonusRunStore(kv).get('p1')).toEqual(a);
    expect(store.get('p2')).toEqual(b);
    store.remove('p1');
    expect(store.get('p1')).toBeNull(); expect(store.get('p2')).toEqual(b);
    store.remove('p2');
    expect(map.has(KEYS.bonusRun)).toBe(false);
  });
  it('#3093 keeps a taken card and what cards paid; a run stored by 0.39.0 goes on without them', () => {
    const { kv, map } = memoryKv(), store = createBonusRunStore(kv), all = FULL_SETS.body;
    const paid: StoredRun = { ...atCards(), run: { ...newRun(9), wins: 31, picks: all, lastOffer: [], card: 'gold' }, cards: { gold: 10, xp: 25 } };
    store.put('p1', paid);
    expect(createBonusRunStore(kv).get('p1')).toEqual(paid);
    const doc = JSON.parse(map.get(KEYS.bonusRun)!) as { runs: Record<string, unknown>[] }, record = doc.runs[0]!;
    const read = (change: object) => { map.set(KEYS.bonusRun, JSON.stringify({ ...doc, runs: [{ ...record, ...change }] })); return store.get('p1'); };
    expect(read({ card: undefined, cards: undefined })).toEqual({ ...paid, run: { ...paid.run, card: null }, cards: { gold: 0, xp: 0 } });
    expect(read({ card: 'silver', cards: { gold: -1, xp: 25 } })).toMatchObject({ run: { card: null }, cards: { gold: 0, xp: 25 } });
    expect(read({ picks: all.slice(0, 20) })?.run.card).toBeNull();   // three bonuses were left: no card
    expect(read({ wins: all.length })?.run.card).toBeNull();          // each win gave a bonus
    expect(read({ card: null, offer: [] })?.run.offer).toEqual([]);   // only cards wait
  });
  it('says when the store refused the run', () => {
    expect(createBonusRunStore(memoryKv(true).kv).put('p1', atCards())).toBe(false);
  });
  it('drops the runs of profiles that are gone', () => {
    const { kv } = memoryKv(), store = createBonusRunStore(kv);
    store.put('p1', atCards()); store.put('p2', atCards());
    store.keepOnly(['p2']);
    expect(store.get('p1')).toBeNull(); expect(store.get('p2')).not.toBeNull();
  });
  it.each([
    ['no document', 'x'], ['another version', { version: 2, runs: [] }],
    ['an unknown bonus', { picks: ['wings'] }], ['a bonus above its highest level', { wins: 9, picks: Array(9).fill('second') }],
    ['more bonuses than wins', { wins: 0, picks: ['feet'] }], ['an offer of an unknown bonus', { offer: ['wings'] }],
    ['a broken seed', { seed: -1 }], ['broken wins', { wins: 1.5 }], ['more wins than a run can have', { wins: 1000 }], ['a broken end', { last: { end: 'left', score: [1, 1] } }], ['a broken score', { last: { end: 'won', score: [1] } }], ['a broken best', { before: 'x' }],
  ])('drops a record with %s', (_name, change) => {
    const { kv, map } = memoryKv(), store = createBonusRunStore(kv);
    store.put('p1', { ...atCards(), run: runPick(atCards().run, atCards().run.offer![0]!) });
    const doc = JSON.parse(map.get(KEYS.bonusRun)!) as { runs: object[] };
    map.set(KEYS.bonusRun, typeof change === 'string' ? '{' : JSON.stringify('version' in change ? change : { ...doc, runs: [{ ...doc.runs[0], ...change }] }));
    expect(createBonusRunStore(kv).get('p1')).toBeNull();
  });
});
