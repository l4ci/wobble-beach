import { describe, expect, it } from 'vitest';
import { createTouchLayoutStore, decodeTouchLayout, emptyTouchLayout, encodeTouchLayout } from '../../../src/storage/touch-layout-codec';
import { KEYS } from '../../../src/storage/keys';
import { parseLocalKey } from '../../../src/storage/doc-keys';
import { isGuestKey } from '../../../src/storage/account-data';

const jump = { h: 'r', v: 'b', x: 69, y: 69, s: 120, o: 60 } as const;

describe('saved places of the touch controls (#3247)', () => {
  it('round-trips both screen shapes apart', () => {
    const layout = { landscape: { jump }, portrait: { cross: { ...jump, h: 'l' as const } } };
    expect(decodeTouchLayout(encodeTouchLayout(layout))).toEqual(layout);
  });

  it.each([null, '', 'x', '[]', '7', 'null', '{"landscape":{}}', '{"version":2,"landscape":{}}'])('gives the standard places for %s', raw => {
    expect(decodeTouchLayout(raw)).toEqual(emptyTouchLayout());
  });

  it.each([
    { ...jump, h: 'm' }, { ...jump, v: 1 }, { ...jump, x: -101 }, { ...jump, h: 'l', x: -1 }, { ...jump, y: '3' }, { ...jump, x: 1e9 },
    { ...jump, s: 60 }, { ...jump, s: 170 }, { ...jump, o: 20 }, { ...jump, o: null }, null, 5,
  ])('drops a broken control and keeps the others: %j', broken => {
    const raw = JSON.stringify({ version: 1, landscape: { jump: broken, crouch: jump }, portrait: 'junk' });
    expect(decodeTouchLayout(raw)).toEqual({ landscape: { crouch: jump }, portrait: {} });
  });

  it('is a device key of its own, outside the account documents and the guest save', () => {
    expect(parseLocalKey(KEYS.touchLayout)).toBeNull();
    expect(isGuestKey(KEYS.touchLayout)).toBe(false);
  });

  it('loads once and writes its own key only', () => {
    const data = new Map<string, string>(), reads: string[] = [];
    const store = createTouchLayoutStore({ get: k => { reads.push(k); return data.get(k) ?? null; }, set: (k, v) => { data.set(k, v); } });
    expect(store.load()).toBe(store.load());
    expect(reads).toEqual([KEYS.touchLayout]);
    store.save({ landscape: { jump }, portrait: {} });
    expect([...data.keys()]).toEqual([KEYS.touchLayout]);
    expect(store.load().landscape.jump).toEqual(jump);
  });
});

describe('blocked or full site storage (#3247)', () => {
  const blocked = (): never => { throw new DOMException('blocked', 'SecurityError'); };

  it('gives the standard places when reading fails', () => {
    expect(createTouchLayoutStore({ get: blocked, set: blocked }).load()).toEqual(emptyTouchLayout());
  });

  it('says so when saving fails, and keeps the arrangement for this session', () => {
    const store = createTouchLayoutStore({ get: () => null, set: blocked });
    const layout = { landscape: { jump }, portrait: {} };
    expect(store.save(layout)).toBe(false);
    expect(store.load()).toBe(layout);
  });
});
