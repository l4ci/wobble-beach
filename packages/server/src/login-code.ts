import { randomInt } from 'node:crypto';
import { LOGIN_CODE_LENGTH } from '@wobble/shared';
export { LOGIN_CODE_LENGTH, isLoginCode } from '@wobble/shared';
/** A uniform code from the system CSPRNG; `randomInt` rejects instead of taking a modulo, and leading zeros stay. */
export function newLoginCode(): string { return randomInt(0, 10 ** LOGIN_CODE_LENGTH).toString().padStart(LOGIN_CODE_LENGTH, '0'); }
