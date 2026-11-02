import { describe, expect, it } from 'vitest';
import {
  decodeOutbox, decodeSyncState, encodeOutbox, parseProfileList, parseRecord, parseSyncRest, readCursor,
} from '../../../src/storage/sync-state-codec';

describe('sync state codec', () => {
  it('decodes seeded, cursor, marks and stamps from bv.sync', () => {
    const s = decodeSyncState(JSON.stringify({
      seeded: true, cursor: 7, keys: ['streak:1', 'bad:1', 5], stamps: { 'stats:a': { t: 3, h: 'x' }, 'bad:z': { t: 1, h: 'y' } },
    }));
    expect(s.seeded).toBe(true);
    expect(s.cursor).toBe(7);
    expect([...s.outbox.keys]).toEqual(['streak:1']);
    expect([...s.outbox.stamps]).toEqual([['stats:a', { t: 3, h: 'x' }]]);
  });
  it('corrupt or non-object input decodes to an empty state', () => {
    for (const raw of ['{nope', 'null', '5', '[1]']) {
      const s = decodeSyncState(raw);
      expect(s, raw).toEqual({ seeded: false, cursor: 0, outbox: { keys: new Set(), stamps: new Map() } });
    }
  });
  it('only a true seeded flag and a safe-integer cursor count', () => {
    expect(decodeSyncState('{"seeded":"yes","cursor":1.5}')).toMatchObject({ seeded: false, cursor: 0 });
    expect(readCursor(9)).toBe(9);
    expect(readCursor(-1)).toBe(0);
    expect(readCursor('9')).toBe(0);
  });
  it('drops stamps without a finite t or a string h', () => {
    const o = decodeOutbox({ stamps: { 'streak:1': { t: 'a', h: 'x' }, 'streak:2': { t: 1 }, 'streak:3': { t: 1, h: 'ok' } } });
    expect([...o.stamps.keys()]).toEqual(['streak:3']);
  });
  it('pending stamp: keeps prev and proofs, filters bad proofs', () => {
    const o = decodeOutbox({ stamps: { 'streak:1': { t: 2, h: 'a', pending: true, prev: 1, proofs: [{ t: 1, h: 'b' }, { t: 'x', h: 'c' }, 4] } } });
    expect(o.stamps.get('streak:1')).toEqual({ t: 2, h: 'a', pending: true, prev: 1, proofs: [{ t: 1, h: 'b' }] });
  });
  it('pre-T5 pending stamp without prev migrates to presync; with prev it does not', () => {
    expect(decodeOutbox({ stamps: { 'streak:1': { t: 2, h: 'a', pending: true } } }).stamps.get('streak:1')).toEqual({ t: 2, h: 'a', pending: true, presync: true });
    expect(decodeOutbox({ stamps: { 'streak:1': { t: 2, h: 'a', pending: true, prev: 1 } } }).stamps.get('streak:1')).not.toHaveProperty('presync');
  });
  it('encodeOutbox replaces keys and stamps, keeps other fields, omits empty ones', () => {
    const rest: Record<string, unknown> = { seeded: true, keys: ['old'], stamps: { old: 1 } };
    encodeOutbox(rest, { keys: new Set(['streak:1']), stamps: new Map([['streak:1', { t: 1, h: 'x' }]]) });
    expect(rest).toEqual({ seeded: true, keys: ['streak:1'], stamps: { 'streak:1': { t: 1, h: 'x' } } });
    encodeOutbox(rest, { keys: new Set(), stamps: new Map() });
    expect(rest).toEqual({ seeded: true });
  });
  it('parseSyncRest keeps an object, anything else is empty', () => {
    expect(parseSyncRest('{"seeded":true,"x":1}')).toEqual({ seeded: true, x: 1 });
    for (const raw of [null, '{nope', 'null', '[1]', '5']) expect(parseSyncRest(raw), String(raw)).toEqual({});
  });
  it('parseRecord: object body, else corrupt', () => {
    expect(parseRecord('{"a":1}')).toEqual({ body: { a: 1 } });
    for (const raw of ['{nope', '[1]', 'null', '5']) expect(parseRecord(raw), raw).toBe('corrupt');
  });
  it('parseProfileList: first record per id, non-lists corrupt', () => {
    const m = parseProfileList(JSON.stringify([{ id: 'a', n: 1 }, { id: 'a', n: 2 }, { id: 'b' }, 7, { name: 'noid' }]));
    expect(m).toEqual(new Map<string, unknown>([['a', { id: 'a', n: 1 }], ['b', { id: 'b' }]]));
    for (const raw of ['{nope', '{}', 'null']) expect(parseProfileList(raw), raw).toBe('corrupt');
  });
});
