import { describe, expect, it } from 'vitest';
import * as R from '../../../src/config/rules';
import { eventForWeek, weeklyEventAt } from '@wobble/shared/protocol';
import { createOpenMatchStore, OPEN_MATCH_LIFE_MS, parseOpenMatch, readOpenMatches, resumable, writeOpenMatches, type OpenMatch } from '../../../src/storage/open-match';
import { encodeReplay } from '../../../src/storage/replay-codec';
import { KEYS } from '../../../src/storage/keys';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import type { InputFrame } from '../../../src/sim/types';
import { SIM_VERSION } from '../../../src/sim/version';

const idle: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const rules = { mode: 'bot' as const, custom: { ...R.CUSTOM_DEFAULT }, turbo: false, setsMode: 3 as const, level: 1, simVersion: SIM_VERSION };

function replay(ticks = 30, over: Partial<typeof rules> = {}) {
  return encodeReplay({ seed: 5, initialFrame: 77, rules: { ...rules, ...over }, frames: Array.from({ length: ticks }, () => [idle, idle] as const) }, {
    id: 'r1', createdAt: 1, names: ['Ann', 'BOT'], skins: [{ id: 'a', parts: [] }, { id: 'b', parts: ['x'] }], faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }],
    colors: [['#111', '#222'], ['#333', '#444']], ballStyle: 0, build: 'test', marks: [], finalChecksum: 123, score: [0, 0], sets: [0, 0], initialFrame: 77,
  });
}
const entry = (over: Partial<OpenMatch> = {}): OpenMatch => ({
  profileId: 'p1', startedAt: 1_000, expiresAt: 1_000 + OPEN_MATCH_LIFE_MS, ticket: null, unpaid: false, variant: null, daytime: 'noon', weekendFactor: 1,
  bot: { name: 'BOT', skin: { id: 'b', parts: ['x'] } }, replay: replay(), ...over,
});
const memory = (): KeyValueStore & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); }, keys: () => [...map.keys()] };
};

describe('the open match record (#2407)', () => {
  it('round trips through the store', () => {
    const kv = memory(), store = createOpenMatchStore(kv), m = entry({ ticket: { id: 't1', account: 'acc', profiles: ['p1', null], expiresAt: 9, career: { profileId: 'p1', opponentId: 'x' } }, unpaid: true });
    expect(store.put(m)).toBe(true);
    expect(store.get('p1')).toEqual(m);
    expect(store.get('other')).toBeNull();
    store.remove('p1');
    expect(store.get('p1')).toBeNull();
    expect(kv.map.has(KEYS.openMatch)).toBe(false);
  });

  it('keeps one entry per profile and leaves the others alone', () => {
    const store = createOpenMatchStore(memory());
    store.put(entry()); store.put(entry({ profileId: 'p2' })); store.put(entry({ startedAt: 5_000 }));
    expect(store.get('p1')?.startedAt).toBe(5_000);
    expect(store.get('p2')).not.toBeNull();
    store.remove('p2');
    expect(store.get('p1')).not.toBeNull();
  });

  it('round trips a weekly event and a career variant', () => {
    const event = weeklyEventAt(Date.UTC(2026, 11, 14, 12));
    const a = entry({ variant: { kind: 'event', weekId: event.weekId, catalogVersion: event.catalogVersion, eventId: event.eventId, level: 2 } });
    const b = entry({ profileId: 'p2', variant: { kind: 'career', opponent: 'whatever' } });
    expect(parseOpenMatch(JSON.parse(JSON.stringify(a)))).toEqual(a);
    expect(parseOpenMatch(JSON.parse(JSON.stringify(b)))).toEqual(b);
    expect(resumable(a)).toBe(true);
    expect(eventForWeek(event.weekId)).not.toBeNull();
  });

  it('reads damaged data as no match and never throws', () => {
    const kv = memory();
    for (const raw of ['', 'not json', '[]', '{"version":2,"entries":[]}', '{"version":1,"entries":"x"}', 'null']) {
      kv.map.set(KEYS.openMatch, raw);
      expect(readOpenMatches(kv)).toEqual([]);
    }
    kv.set = () => { throw new Error('full'); };
    expect(writeOpenMatches(kv, [entry()])).toBe(false);
    kv.get = () => { throw new Error('blocked'); };
    expect(readOpenMatches(kv)).toEqual([]);
  });

  it('drops a damaged entry and keeps its neighbours', () => {
    const kv = memory(), good = entry({ profileId: 'good' });
    const bad = [{ ...entry({ profileId: 'a' }), replay: { ...replay(), body: 'garbage' } }, { ...entry({ profileId: 'b' }), daytime: 'midnight-sun' },
      { ...entry({ profileId: 'c' }), startedAt: -1 }, { ...entry({ profileId: 'd' }), variant: { kind: 'event', weekId: 'x', catalogVersion: 1, eventId: 'y', level: 0 } },
      { ...entry({ profileId: 'e' }), replay: replay(30, { mode: '2p' as never }) }, { ...entry({ profileId: 'f' }), ticket: { id: '' } }, { ...entry({ profileId: 'g' }), weekendFactor: 0 }, null, 3];
    kv.map.set(KEYS.openMatch, JSON.stringify({ version: 1, entries: [...bad, good] }));
    expect(readOpenMatches(kv).map(m => m.profileId)).toEqual(['good']);
  });

  it('marks a match of another sim version as not resumable, but still reads it', () => {
    const old = entry({ replay: replay(30, { simVersion: SIM_VERSION - 1 }) });
    const parsed = parseOpenMatch(JSON.parse(JSON.stringify(old)));
    expect(parsed).not.toBeNull();
    expect(resumable(parsed!)).toBe(false);
    expect(resumable(entry())).toBe(true);
  });

  it('does not resume a career opponent that the catalogue no longer has', () => {
    expect(resumable(entry({ variant: { kind: 'career', opponent: 'gone-opponent' } }))).toBe(false);
  });
});
