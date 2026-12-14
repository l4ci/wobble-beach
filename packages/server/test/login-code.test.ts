import { describe, expect, it, vi } from 'vitest';
const draws: number[] = [];
const ranges: [number, number][] = [];
vi.mock('node:crypto', async importOriginal => {
  const real = await importOriginal<typeof import('node:crypto')>();
  return { ...real, randomInt: (min: number, max: number) => { ranges.push([min, max]); return draws.length ? draws.shift()! : real.randomInt(min, max); } };
});
import { LOGIN_CODE_LENGTH, isLoginCode } from '@wobble/shared';
const { newLoginCode } = await import('../src/login-code');
describe('sign-in code generator', () => {
  it('always has six digits and keeps leading zeros', () => {
    expect(LOGIN_CODE_LENGTH).toBe(6);
    draws.push(0, 42, 999999, 100000);
    expect([newLoginCode(), newLoginCode(), newLoginCode(), newLoginCode()]).toEqual(['000000', '000042', '999999', '100000']);
    for (let i = 0; i < 500; i++) expect(newLoginCode()).toMatch(/^[0-9]{6}$/);
  });
  it('draws one uniform integer from the whole range, never from Math.random', () => {
    ranges.length = 0;
    const spy = vi.spyOn(Math, 'random');
    newLoginCode();
    expect(ranges).toEqual([[0, 1_000_000]]);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
  it('validates exactly six ASCII digits', () => {
    expect(isLoginCode('123456')).toBe(true); expect(isLoginCode('000000')).toBe(true);
    for (const bad of ['12345', '1234567', '12345a', ' 12345', '１２３４５６', 123456, null, undefined, '']) expect(isLoginCode(bad)).toBe(false);
  });
});
