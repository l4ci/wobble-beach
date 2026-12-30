import { describe, expect, it } from 'vitest';
import { FEEDBACK_ROUTES, ROUTES } from '@wobble/shared/protocol';
import { isStorableJson, WITHHELD_BODY } from '../src/http/storable-body';

// The store contracts (replay-store-contract, account-saves-contract) prove the routes on memory and PostgreSQL.
describe('2781 text the stores can keep', () => {
  it.each([undefined, null, true, 1.5, '', 'ü\u0001\u2028\uffff', '😀👨‍👩‍👧', { 'k😀': ['\\u0000', { a: null }] }])('keeps %j', value => {
    expect(isStorableJson(value)).toBe(true);
  });
  it.each(['\u0000', 'a\ud83d', '\ude00a', '\ude00\ud83d', ['ok', ['\u0000']], { a: { b: 'x\ud83d' } }, { a: { '\ud83d': 1 } }])('refuses %j', value => {
    expect(isStorableJson(value)).toBe(false);
  });
  it('reads a deeply nested body without a stack overflow', () => {
    const depth = 200_000;
    expect(isStorableJson(JSON.parse('['.repeat(depth) + '"\\u0000"' + ']'.repeat(depth)))).toBe(false);
  });
  it('withholds with a value that no request guard accepts', () => {
    const guarded = Object.entries({ ...ROUTES, ...FEEDBACK_ROUTES }).filter(([, route]) => 'req' in route);
    expect(guarded.length).toBeGreaterThan(0);
    const accepting = guarded.filter(([, route]) => (route as unknown as { req: (v: unknown) => boolean }).req(WITHHELD_BODY)).map(([name]) => name);
    expect(accepting).toEqual([]);
  });
});
