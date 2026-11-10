import { describe, expect, it } from 'vitest';
import { LOGIN_CODE_LENGTH, ROUTES, isLoginCode, normalizeLoginCode } from '../../../packages/shared/src/protocol';

describe('sign-in code protocol', () => {
  it('is six digits', () => { expect(LOGIN_CODE_LENGTH).toBe(6); });
  it('accepts only whole codes of ASCII digits', () => {
    expect(isLoginCode('123456')).toBe(true);
    expect(isLoginCode('000000')).toBe(true);
    for (const bad of ['', '12345', '1234567', '12345a', ' 12345', '１２３４５６', 123456, null, undefined]) expect(isLoginCode(bad)).toBe(false);
  });
  it('drops spaces, dashes and line breaks between digits', () => {
    for (const pasted of ['123456', '123 456', '123-456', ' 123 456 ', '1-2-3-4-5-6', '123–456', '123−456', '123\n456', '123\t456']) {
      expect(normalizeLoginCode(pasted), pasted).toBe('123456');
    }
  });
  it('keeps leading zeros', () => { expect(normalizeLoginCode('000 042')).toBe('000042'); });
  it('rejects what is not a whole code after cleaning', () => {
    for (const bad of ['', '   ', '12345', '12-34', '1234567', 'abc123', '12.3456', '123456a']) expect(normalizeLoginCode(bad), bad).toBeNull();
  });
  it('has its own route, a session reply', () => {
    expect(ROUTES.accountLoginCode).toMatchObject({ method: 'POST', path: '/account/login/code' });
    expect(ROUTES.accountLoginCode.res({ accountId: 'a', isAdmin: false, csrfToken: 'c' })).toBe(true);
  });
});
