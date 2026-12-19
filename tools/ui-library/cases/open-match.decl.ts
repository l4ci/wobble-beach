import { caseDeclaration } from '../case-declaration.ts';
import { C, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 116;
export const caseDecls = [
  ...['home', 'play'].flatMap(screen => [
    { id: `open-match-${screen}-open`, states: screen === 'play' ? ['open', 'confirm', 'locked'] : ['open', 'confirm'] },
    { id: `open-match-${screen}-expired`, states: ['expired'] },
  ]),
];
export const decl = caseDeclaration(caseDecls);

const all = caseDecls.map(c => c.id);
const NOTICE = `${C}open-match-notice.ts`;
/** The match-in-progress notice (#2407): the notice module and its buttons, on the home and the play screen. */
export const obligations: readonly Obligation[] = [
  ...['ui-module', 'control:button.btn', 'control:button.btn@2', 'control:button.btn@3', 'control:button.btn@4'].map(id => at(NOTICE, id, 'match in progress notice', ['open', 'confirm', 'expired'], all)),
  at('src/ui/contracts/open-match.ts', 'state:OpenMatchView.state.open', 'match in progress notice', ['open'], all.filter(id => id.endsWith('-open'))),
  at('src/ui/contracts/open-match.ts', 'state:OpenMatchView.state.expired', 'match in progress notice', ['expired'], all.filter(id => id.endsWith('-expired'))),
];
