import { expect, it } from 'vitest';
import { startScreen } from '../../../src/app/navigation/start-screen';

it.each([
  ['', null], ['#/', null], ['#/career', null], ['#/play', null], ['#/play/online', null], ['#/play/tournament', null],
  ['#/settings', 'm-settings'], ['#/profile/account', 'm-account'], ['#/account', 'm-account'],
  ['#/play/bot', 'm-step2'], ['#/play/bots', 'm-step2'], ['#/play/local', 'm-step2'],
  ['#account-token=abc&account-hint=x', 'm-account'], ['#account-delete-token=abc', 'm-account'],
] as const)('address %s waits for %s before the start menu', (hash, id) => { expect(startScreen(hash)).toBe(id); });
