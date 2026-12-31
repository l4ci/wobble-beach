import { describe, expect, it } from 'vitest';
import { MOVES_STANDARD } from '../../../src/config/moves';
import type { ReplayDoc } from '../../../src/storage/replay-codec';
import { DIFF } from '../../../src/config/difficulty';
import { CUSTOM_CHOICES, CUSTOM_DEFAULT, effBallR } from '../../../src/config/rules';
import { CUSTOM_KEYS } from '@wobble/shared/protocol';
import type { InputLog } from '../../../src/sim/replay';
import type { ReplayMeta } from '../../../src/storage/replay-codec';

const codecPath = '../../../src/storage/replay-codec';
const codec = await import(codecPath).catch(() => ({})) as Partial<typeof import('../../../src/storage/replay-codec')>;
const storePath = '../../../src/storage/replay-store';
const storeModule = await import(storePath).catch(() => ({})) as Partial<typeof import('../../../src/storage/replay-store')>;

export function replayMeta(id = 'r1', createdAt = 1): ReplayMeta {
  return { id, createdAt, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }],
    faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }],
    colors: [['#a', '#b'], ['#c', '#d']], ballStyle: 0, build: 'test', marks: [{ tick: 3, side: 0, score: [1, 0] }],
    finalChecksum: 123, score: [15, 8], sets: [1, 0] };
}
export function replayLog(): InputLog {
  const a = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
  const b = { ...a, axis: 126 / 1024, dragX: 123 };
  return { seed: 7, rules: { simVersion: 5, mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 },
    frames: [[a, a], [{ ...a }, { ...a }], [b, a]] };
}

describe('replay codec', () => {
  it('accepts earlier skies and validates new arena and set lighting data', () => {
    const doc = codec.encodeReplay!(replayLog(), replayMeta());
    const sky = { daytime: 'dawn', seasons: [] };
    const valid = (scenery: object) => codec.validateReplayDoc!({ ...doc, scenery });
    expect(valid(sky)).toBe(true);
    expect(valid({ ...sky, arena: 'snow', later: ['night', 'dusk'] })).toBe(true);
    expect(valid({ ...sky, arena: 'unknown' })).toBe(false);
    expect(valid({ ...sky, later: ['invalid'] })).toBe(false);
    expect(valid({ ...sky, later: Array(5).fill('dusk') })).toBe(false);
  });
  it('exports its persistence seam', () => {
    expect(codec.encodeReplay).toBeTypeOf('function');
    expect(storeModule.ReplayStore).toBeTypeOf('function');
  });
  it('compresses identical frame pairs losslessly and isolates mutable data', () => {
    const log = replayLog();
    const doc = codec.encodeReplay!(log, replayMeta());
    expect(doc.length).toBe(3);
    expect(doc.body.split(',')[0]).toBe('=*2');
    expect(codec.decodeReplay!(JSON.parse(JSON.stringify(doc)))).toEqual(log);
    doc.rules.custom.points = 25;
    expect(log.rules.custom.points).toBe(15);
  });
  it('keeps the stored gravity of a replay made before #2492 (0.55): it validates and decodes as recorded', () => {
    const log = replayLog();
    log.rules.custom = { ...CUSTOM_DEFAULT, on: true, gravity: 0.55 };
    const doc = JSON.parse(JSON.stringify(codec.encodeReplay!(log, replayMeta())));
    expect(codec.validateReplayDoc!(doc)).toBe(true);
    expect(codec.decodeReplay!(doc).rules.custom.gravity).toBe(0.55);
  });
  it('3152 accepts every rule value the game offers or once offered, and refuses all others', () => {
    const doc = codec.encodeReplay!(replayLog(), replayMeta());
    const valid = (rules: object) => codec.validateReplayDoc!({ ...doc, rules: { ...doc.rules, ...rules } });
    const custom = (k: string, v: unknown) => valid({ custom: { ...CUSTOM_DEFAULT, on: true, [k]: v } });
    for (const k of CUSTOM_KEYS) {
      for (const v of CUSTOM_CHOICES[k]) expect(custom(k, v), `${k} ${v}`).toBe(true);
      for (const v of [1000, 0.001, -1, 0.123]) expect(custom(k, v), `${k} ${v}`).toBe(false);
    }
    expect(custom('gravity', 0.55)).toBe(true);
    for (const ball of CUSTOM_CHOICES.ball) expect(valid({ ballR: effBallR({ ...doc.rules, custom: { ...CUSTOM_DEFAULT, on: true, ball } }) }), `ball ${ball}`).toBe(true);
    expect(valid({ ballR: effBallR({ ...doc.rules, run: { v: 1, step: 3, picks: ['ball', 'ball'] } }) })).toBe(true);
    for (const ballR of [0.001, 10, 60, 1000]) expect(valid({ ballR }), `ballR ${ballR}`).toBe(false);
    for (const maxTouches of CUSTOM_CHOICES.touches) expect(valid({ maxTouches })).toBe(true);
    for (const maxTouches of [4, 1000]) expect(valid({ maxTouches }), `touches ${maxTouches}`).toBe(false);
    for (const level of DIFF.keys()) expect(valid({ level })).toBe(true);
    for (const level of [DIFF.length, 1000]) expect(valid({ level }), `level ${level}`).toBe(false);
  });
  it('1864 rejects arrays in enum fields even when their string coercion names a valid value', () => {
    const doc = codec.encodeReplay!(replayLog(), replayMeta());
    for (const bad of [
      { ...doc, rules: { ...doc.rules, mode: ['online'] } },
      { ...doc, faces: [{ ...doc.faces[0], kind: ['neutral'] }, doc.faces[1]] },
    ]) {
      expect(codec.validateReplayDoc!(bad)).toBe(false);
      expect(() => codec.decodeReplay!(bad as typeof doc)).toThrow('Invalid replay data');
    }
  });
  it('2976 takes a match of a Bonus Run, which the open match needs, but no unknown rules of one', () => {
    const doc = codec.encodeReplay!(replayLog(), replayMeta()), withRun = (run: object) => ({ ...doc, rules: { ...doc.rules, run } });
    expect(codec.validateReplayDoc!(withRun({ v: 1, step: 2, picks: ['feet'] }))).toBe(true);
    for (const bad of [{ v: 2, step: 2, picks: [] }, { v: 1, step: 0, picks: [] }, { v: 1, step: 2, picks: ['wings'] }, { v: 1, step: 1, picks: ['feet'] }]) expect(codec.validateReplayDoc!(withRun(bad))).toBe(false);
  });
  it('keeps the moves of a playtest as recorded and refuses numbers outside their range (#3063)', () => {
    const doc = codec.encodeReplay!(replayLog(), replayMeta()), withMoves = (moves: unknown) => JSON.parse(JSON.stringify({ ...doc, rules: { ...doc.rules, moves } })) as ReplayDoc;
    for (const moves of [1, MOVES_STANDARD]) expect(codec.decodeReplay!(withMoves(moves)).rules.moves, JSON.stringify(moves)).toEqual(moves);
    for (const moves of [2, '1', { v: 2 }, { ...MOVES_STANDARD, crouchHeight: 0.9 }]) expect(() => codec.decodeReplay!(withMoves(moves)), JSON.stringify(moves)).toThrow('Invalid replay data');
  });
  it('rejects malformed metadata, rules and incomplete or oversized runs', () => {
    const doc = codec.encodeReplay!(replayLog(), replayMeta());
    expect(codec.validateReplayDoc!(doc)).toBe(true);
    expect(codec.validateReplayDoc!({ ...doc, rules: { ...doc.rules, personality: ['classic', 'lobber'] } }), 'a known personality (#1724)').toBe(true);
    for (const bad of [null, { ...doc, version: 2 }, { ...doc, seed: undefined }, { ...doc, names: ['A'] },
      { ...doc, rules: { ...doc.rules, custom: {} } }, { ...doc, rules: { ...doc.rules, personality: ['classic', 'grumpy'] } }, { ...doc, rules: { ...doc.rules, personality: ['lobber'] } }, { ...doc, length: 4 }, { ...doc, length: 2 }, { ...doc, body: '=*99' },
      { ...doc, body: '=*100' }, { ...doc, body: '=*0,=*3' }, { ...doc, body: '=*2,Z9' }, { ...doc, body: '=*2,A1A1' },
      { ...doc, body: '=*2,F2g' }, { ...doc, body: '=*3,,' }, { ...doc, body: 'D99999999999*3' }, { ...doc, body: '=*2,=/=/=' }, { ...doc, length: 2e6 }]) {
      expect(codec.validateReplayDoc!(bad)).toBe(false);
      expect(() => codec.decodeReplay!(bad as typeof doc)).toThrow();
    }
  });
  it('725 accepts a replay at the tick limit and rejects one tick beyond it', () => {
    const doc = codec.encodeReplay!(replayLog(), replayMeta());
    const max = codec.MAX_TICKS!;
    expect(max).toBeGreaterThanOrEqual(3 * 3600 * 60);
    expect(codec.validateReplayDoc!({ ...doc, length: max, body: `=*${max}` })).toBe(true);
    const over = { ...doc, length: max + 1, body: `=*${max + 1}` };
    expect(codec.validateReplayDoc!(over)).toBe(false);
    expect(() => codec.decodeReplay!(over)).toThrow();
  });
  it('725 records a three hour match through the encoder and loads it back', () => {
    const log = replayLog(), [a, b] = log.frames[2];
    const ticks = 3 * 3600 * 60 - 1000;
    const frames = Array.from({ length: ticks }, (_, i) => (i % 97 === 0 ? [b, a] : [a, a]) as [typeof a, typeof a]);
    const doc = codec.encodeReplay!({ ...log, frames }, replayMeta());
    expect(doc.length).toBe(ticks);
    expect(ticks).toBeLessThan(codec.MAX_TICKS!);
    expect(codec.validateReplayDoc!(JSON.parse(JSON.stringify(doc)))).toBe(true);
    expect(codec.decodeReplay!(doc).frames.length).toBe(ticks);
  });
  it('273 round-trips isolated per-side equipment and reads old singleton replays', () => {
    const meta = { ...replayMeta(), ballBySide: ['ball:earth', 'ball:swirl'] as ['ball:earth', 'ball:swirl'] };
    const doc = codec.encodeReplay!(replayLog(), meta);
    meta.ballBySide.reverse();
    expect(doc.ballBySide).toEqual(['ball:earth', 'ball:swirl']);
    expect(codec.validateReplayDoc!(doc)).toBe(true);
    expect(codec.validateReplayDoc!({ ...doc, ballBySide: ['ball:unknown', 'ball:logo'] })).toBe(false);
    expect(codec.validateReplayDoc!({ ...doc, ballBySide: ['ball:earth'] })).toBe(false);
    const legacy = { ...doc }; delete legacy.ballBySide;
    expect(codec.validateReplayDoc!(legacy)).toBe(true);
    expect(codec.decodeReplay!(doc)).toEqual(codec.decodeReplay!(legacy));
  });
  it('1095 stores the country of both players; an old replay without it still loads', () => {
    const meta = { ...replayMeta(), countries: ['DE', null] as [string | null, string | null] };
    const doc = codec.encodeReplay!(replayLog(), meta);
    meta.countries.reverse();
    expect(doc.countries).toEqual(['DE', null]);
    expect(codec.validateReplayDoc!(JSON.parse(JSON.stringify(doc)))).toBe(true);
    expect(codec.validateReplayDoc!({ ...doc, countries: ['DE'] })).toBe(false);
    expect(codec.validateReplayDoc!({ ...doc, countries: [1, null] })).toBe(false);
    expect(codec.validateReplayDoc!({ ...doc, countries: ['XX', 'GB'] })).toBe(true);
    expect(codec.validateReplayDoc!({ ...doc, countries: ['ZZ', null] })).toBe(false);
    expect(codec.validateReplayDoc!({ ...doc, countries: ['', null] })).toBe(false);
    expect(codec.validateReplayDoc!({ ...doc, countries: ['de', null] })).toBe(false);
    expect(codec.validateReplayDoc!({ ...doc, countries: ['D'.repeat(100_000), null] })).toBe(false);
    const legacy = { ...doc }; delete legacy.countries;
    expect(codec.validateReplayDoc!(legacy)).toBe(true);
    expect(codec.decodeReplay!(doc)).toEqual(codec.decodeReplay!(legacy));
  });
  it('2365 round-trips public ids; an old replay without them still loads', () => {
    const id = 'AbCdEfGhIjKlMnOpQrSt_-';
    const meta = { ...replayMeta(), publicIds: [id, null] as [string | null, string | null] };
    const doc = codec.encodeReplay!(replayLog(), meta);
    meta.publicIds.reverse();
    expect(doc.publicIds).toEqual([id, null]);
    expect(codec.validateReplayDoc!(JSON.parse(JSON.stringify(doc)))).toBe(true);
    expect(codec.validateReplayDoc!({ ...doc, publicIds: [id] })).toBe(false);
    expect(codec.validateReplayDoc!({ ...doc, publicIds: [null, null] })).toBe(true);
    // Only the 22-character public id form: no e-mail, no other id shape, no oversized text.
    for (const bad of ['p@example.com', 'short', id + 'x', 'a/'.repeat(11), 7, 'A'.repeat(100_000)])
      expect(codec.validateReplayDoc!({ ...doc, publicIds: [bad, null] }), String(bad).slice(0, 20)).toBe(false);
    const legacy = { ...doc }; delete legacy.publicIds;
    expect(codec.validateReplayDoc!(legacy)).toBe(true);
    expect(codec.decodeReplay!(doc)).toEqual(codec.decodeReplay!(legacy));
  });
  it('2641 round-trips the own side; an old replay without it still loads, a broken value does not', () => {
    for (const side of [0, 1] as const) {
      const doc = codec.encodeReplay!(replayLog(), { ...replayMeta(), ownSide: side });
      expect(doc.ownSide).toBe(side);
      expect(codec.validateReplayDoc!(JSON.parse(JSON.stringify(doc)))).toBe(true);
    }
    const doc = codec.encodeReplay!(replayLog(), replayMeta());
    expect(doc.ownSide).toBeUndefined();
    expect(codec.validateReplayDoc!(doc)).toBe(true);
    for (const bad of [2, -1, '0', null, [0], 0.5, true])
      expect(codec.validateReplayDoc!({ ...doc, ownSide: bad }), String(bad)).toBe(false);
  });
  it('refuses analog values off the sampling grid instead of rounding them', () => {
    const log = replayLog(), [a, b] = log.frames[2];
    expect(() => codec.encodeReplay!({ ...log, frames: [[{ ...a, axis: 0.123456789 }, b]] }, replayMeta())).toThrow();
    expect(() => codec.encodeReplay!({ ...log, frames: [[{ ...a, axis: 0, dragX: 12.5 }, b]] }, replayMeta())).toThrow();
  });
  it('round-trips flags, releases, ramps and both sides', () => {
    const f = (o: Partial<import('../../../src/sim/types').InputFrame>) => ({ left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null, ...o });
    const log = replayLog();
    log.frames = [[f({ dragX: 0 }), f({ left: true })], [f({ dragX: 3, axis: -1 }), f({ left: true })], [f({ dragX: 6, axis: -1 }), f({ jump: true, jumpPressed: true, axis: 0.5 })],
      [f({ dragX: 9, jump: true }), f({ right: true, axis: 1 })], [f({ dragX: -4 }), f({})], [f({}), f({ dragX: 800 })], [f({}), f({})]];
    const doc = codec.encodeReplay!(log, replayMeta());
    expect(codec.decodeReplay!(JSON.parse(JSON.stringify(doc)))).toEqual(log);
    const ramp = codec.encodeReplay!({ ...log, frames: [0, 1, 2, 3, 4].map(i => [f({ dragX: 2 + 3 * i }), f({})] as [never, never]) }, replayMeta());
    expect(ramp.body).toBe('D2,D3*4'); // a steady ramp is one run
  });
  it('stores detached documents, lists newest first and survives corrupt data', () => {
    const values = new Map<string, string>();
    const kv = { get: (k: string) => values.get(k) ?? null, set: (k: string, v: string) => { values.set(k, v); }, remove: (k: string) => { values.delete(k); } };
    const store = new storeModule.ReplayStore!(kv);
    expect(store.save(codec.encodeReplay!(replayLog(), replayMeta('old', 1)))).toBe(true);
    expect(store.save(codec.encodeReplay!(replayLog(), replayMeta('new', 2)))).toBe(true);
    expect(store.list().map(d => d.id)).toEqual(['new', 'old']);
    values.set('bv.replay:new', '{broken');
    expect(store.load('new')).toBeNull();
    expect(store.list().map(d => d.id)).toEqual(['old']);
    expect(store.remove('old')).toBe(true);
    expect(store.load('old')).toBeNull();
  });
  it('reports quota failures without throwing', () => {
    const store = new storeModule.ReplayStore!({ get: () => null, set: () => { throw new Error('quota'); }, remove: () => {} });
    expect(store.save(codec.encodeReplay!(replayLog(), replayMeta()))).toBe(false);
  });
});

it('keeps optional tournament metadata detached and rejects malformed labels or indices (#380)', () => {
  const meta = { ...replayMeta(), tournament: { round: 'Semifinal', matchIndex: 1 } };
  const doc = codec.encodeReplay!(replayLog(), meta);
  meta.tournament.round = 'Changed';
  expect(doc.tournament).toEqual({ round: 'Semifinal', matchIndex: 1 });
  const stored = JSON.parse(JSON.stringify(doc));
  expect(codec.validateReplayDoc!(stored)).toBe(true);
  expect(codec.decodeReplay!(stored)).toEqual(replayLog());
  for (const tournament of [null, {}, { round: '', matchIndex: 0 }, { round: 'Final', matchIndex: -1 }, { round: 'Final', matchIndex: 0.5 }]) {
    expect(codec.validateReplayDoc!({ ...doc, tournament })).toBe(false);
  }
  const { tournament: _tournament, ...legacy } = doc;
  expect(codec.validateReplayDoc!(legacy)).toBe(true);
});
