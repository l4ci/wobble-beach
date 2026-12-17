import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, CUSTOM_FIELDS, CUSTOM_KEYS, isCustomShape, type MatchTicketRequest } from '@wobble/shared';
import { storedRules } from '../src/match-submit';
import { parseRules } from '../../../src/net/handshake';

/**
 * The online handshake and the server ticket route check the Custom-rule fields of one table (#1948): both accept every allowed
 * value of every field and refuse the same values. They differ only in policy: the route reads an absent late field as its default.
 */
type Custom = Record<string, unknown>;
const ticket = (custom: Custom): MatchTicketRequest =>
  ({ mode: 'online', rules: { mode: 'online', turbo: false, setsMode: 1, custom } }) as unknown as MatchTicketRequest;
const route = (custom: Custom) => storedRules(ticket(custom))?.custom ?? null;
const handshake = (custom: Custom) => parseRules({ mode: 'online', turbo: false, setsMode: 1, custom })?.custom ?? null;
const BASE: Custom = { ...CUSTOM_DEFAULT, on: true };
const OFF_TABLE: unknown[] = [12345, -1, 0.5, NaN, Infinity, 'x', null, {}, [], 1n];

describe('custom-rule fields: handshake and ticket route (#1948)', () => {
  it('both accept every allowed value of every field and keep it', () => {
    for (const k of CUSTOM_KEYS) for (const v of CUSTOM_FIELDS[k].choices) {
      const custom = { ...BASE, [k]: v };
      expect(handshake(custom), `${k}=${String(v)}`).toEqual(custom);
      expect(route(custom), `${k}=${String(v)}`).toEqual(custom);
    }
  });

  it('both refuse the same values', () => {
    for (const k of [...CUSTOM_KEYS, 'on'] as const) {
      const allowed: readonly unknown[] = k === 'on' ? [true, false] : CUSTOM_FIELDS[k].choices;
      for (const v of [...OFF_TABLE, ...(allowed.includes(true) ? [0, 1, 'true'] : [true, false])].filter(x => !allowed.includes(x))) {
        const custom = { ...BASE, [k]: v };
        expect(handshake(custom), `handshake ${k}=${String(v)}`).toBeNull();
        expect(route(custom), `route ${k}=${String(v)}`).toBeNull();
      }
    }
  });

  it('both copy only the known fields', () => {
    const custom = { ...BASE, extra: 1 };
    expect(handshake(custom)).toEqual(BASE);
    expect(route(custom)).toEqual(BASE);
  });

  it('an absent field: the handshake refuses, the route reads a late field as its default and refuses an early one', () => {
    for (const k of CUSTOM_KEYS) {
      const custom: Custom = { ...BASE, [k]: undefined };
      expect(handshake(custom), k).toBeNull();
      expect(route(custom), k).toEqual(CUSTOM_FIELDS[k].late ? { ...BASE, [k]: CUSTOM_FIELDS[k].def } : null);
    }
  });
});

describe('the Moon gravity of before #2492 (0.55) from a released client', () => {
  const old = { ...BASE, gravity: 0.55 };
  it('the handshake refuses it: a released build never reaches it, and a silent remap would split the two sides', () => {
    expect(handshake(old)).toBeNull();
  });
  it('the ticket route stores it as it is, because that client simulates 0.55 and the log must verify at 0.55', () => {
    expect(route(old)).toEqual(old);
    expect(route({ ...BASE, gravity: 0.7 })).toEqual({ ...BASE, gravity: 0.7 });
  });
  it('the route still refuses every other value outside the table', () => {
    expect(route({ ...BASE, gravity: 0.56 })).toBeNull();
    expect(route({ ...BASE, ball: 0.55 })).toBeNull();
  });
});

describe('custom-rule shape check (#1948)', () => {
  const finite = (n: number) => Number.isFinite(n);
  it('needs `on` and every early field, lets a late field be absent', () => {
    expect(isCustomShape(BASE, finite)).toBe(true);
    expect(isCustomShape({ ...BASE, on: undefined }, finite)).toBe(false);
    for (const k of CUSTOM_KEYS) expect(isCustomShape({ ...BASE, [k]: undefined }, finite), k).toBe(CUSTOM_FIELDS[k].late);
  });
  it('checks the kind of each field, not its allowed values', () => {
    for (const k of CUSTOM_KEYS) {
      const bool = typeof CUSTOM_FIELDS[k].def === 'boolean';
      expect(isCustomShape({ ...BASE, [k]: bool ? 1 : true }, finite), k).toBe(false);
      expect(isCustomShape({ ...BASE, [k]: null }, finite), k).toBe(false);
      if (!bool) {
        expect(isCustomShape({ ...BASE, [k]: 12345 }, finite), k).toBe(true);
        expect(isCustomShape({ ...BASE, [k]: NaN }, finite), k).toBe(false);
      }
    }
  });
});
