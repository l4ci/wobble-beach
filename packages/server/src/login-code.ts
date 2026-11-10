import { randomInt } from 'node:crypto';
/** Digits in the sign-in code. The client normalises pasted input to this length. */
export const LOGIN_CODE_LENGTH = 6;
/** A uniform code from the system CSPRNG; `randomInt` rejects instead of taking a modulo, and leading zeros stay. */
export function newLoginCode(): string { return randomInt(0, 10 ** LOGIN_CODE_LENGTH).toString().padStart(LOGIN_CODE_LENGTH, '0'); }
/** Exactly the digits the server issues; the client strips spaces and dashes before it sends. */
export const isLoginCode = (value: unknown): value is string => typeof value === 'string' && value.length === LOGIN_CODE_LENGTH && /^[0-9]+$/.test(value);
