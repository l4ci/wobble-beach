import { caseDeclaration, kase } from '../case-declaration.ts';
import { U, at, same } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 14;
export const caseDecls = [
  kase('leaderboard', 'off', 'guest', 'loading', 'error', 'empty', 'ready', 'outside', 'no-entry', 'unrated', 'inactive', 'tie', 'long-name', 'scopes', 'scope-country', 'scope-fallback', 'rules-help'),
  kase('leaderboard-hidden', 'hidden', 'hide-help')
];
export const decl = caseDeclaration(caseDecls);

const LB = `${U}leaderboard.ts`;
const XL = 'src/ui/contracts/leaderboard.ts';
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${U}leaderboard.ts`, 'ui-module', 'screen module', ['ready'], ['leaderboard']),
  // Leaderboard (#1334): every LeaderboardView status has a same-named state of the leaderboard case.
  at('src/ui/screens/defs.ts', 'screen:m-leaderboard', 'leaderboard screen', ['off', 'guest', 'loading', 'error', 'empty', 'ready', 'outside', 'no-entry', 'unrated', 'inactive', 'tie', 'long-name', 'scopes', 'scope-country', 'scope-fallback', 'rules-help', 'hidden'], ['leaderboard', 'leaderboard-hidden']),
  at(LB, 'control:button#lb-retry', 'retry button', ['error'], ['leaderboard']),
  // A guest's Sign in (#2322), in place of the own line.
  at(LB, 'control:button#lb-signin', 'sign-in button', ['guest'], ['leaderboard']),
  // Regional boards (#1699): the selected scope, with the fallback to Global when the selected board is gone.
  at(XL, 'state:LeaderboardScope.global', 'leaderboard scope', ['scopes', 'scope-fallback'], ['leaderboard']),
  at(XL, 'state:LeaderboardScope.continent', 'leaderboard scope', ['scopes'], ['leaderboard']),
  at(XL, 'state:LeaderboardScope.country', 'leaderboard scope', ['scope-country'], ['leaderboard']),
  ...same(XL, 'LeaderboardView.status', ['off', 'loading', 'ready', 'error'], 'leaderboard status', 'leaderboard'),
];
