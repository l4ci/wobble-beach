import { expect, it } from 'vitest';
import { startScreens } from '../../../src/app/navigation/start-screen';

it.each([
  ['', []], ['#/', []], ['#/career', []], ['#/play', []], ['#/play/online', []],
  ['#/settings', ['m-settings']], ['#/profile/account', ['m-account']], ['#/account', ['m-account']],
  ['#/play/bot', ['m-step2']], ['#/play/bots', ['m-step2']], ['#/play/local', ['m-step2']],
  // The setup opens with its bracket loaded (#2980); a bracket or match that is gone leads to the setup too.
  ['#/play/tournament', ['m-tour', 'tour']], ['#/tournament', ['m-tour', 'tour']],
  ['#/match/tournament', ['m-tour', 'tour']], ['#/match/tournament/pause', ['m-tour', 'tour']], ['#/match/online', []],
  ['#account-token=abc&account-hint=x', ['m-account']], ['#account-delete-token=abc', ['m-account']],
] as const)('address %s waits for %j before the start menu', (hash, ids) => { expect(startScreens(hash)).toEqual(ids); });
