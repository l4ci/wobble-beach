import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 120;
export const caseDecls = [
  kase('bonus-run-card', 'start', 'cards', 'chosen', 'again', 'left', 'result', 'gave-up', 'stopped'),
  kase('bonus-run-marks', 'pictures', 'strip', 'pause-list'),
];
export const decl = caseDeclaration(caseDecls);

const S = `${U}bonus-run.ts`, P = 'src/ui/contracts/bonus-run.ts';
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  ...([['ui-module', S], ['screen:m-bonus-run', 'src/ui/screens/defs.ts'], ['control:button#br-go', S], ['control:button.br-card', S], ['registry:RUN_STEPS.*computed', `${C}bonus-art.ts`]] as const)
    .map(([id, file]) => at(file, id, 'card of the Bonus Run', ['start', 'cards', 'chosen', 'again', 'left', 'result', 'gave-up', 'stopped'], ['bonus-run-card'])),
  // How a match ended decides the view that follows it.
  ...([['won', 'cards'], ['lost', 'result'], ['gaveUp', 'gave-up'], ['left', 'left']] as const).map(([end, state]) => at(P, `state:RunMatchEnd.end.${end}`, 'card of the Bonus Run', [state], ['bonus-run-card'])),
  ...['bonus-art.ts', 'run-marks.ts'].map(file => at(`${C}${file}`, 'ui-module', 'pictures and marks of the bonuses', ['pictures', 'strip', 'pause-list'], ['bonus-run-marks'])),
];
