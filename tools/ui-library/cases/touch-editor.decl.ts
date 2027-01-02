import { caseDeclaration, kase } from '../case-declaration.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 124;
export const caseDecls = [
  kase('touch-editor', 'upright', 'sideways', 'selected', 'crouch', 'no-space', 'cross'),
  kase('settings-arrange', 'ready', 'blocked'),
];
export const decl = caseDeclaration(caseDecls);

const E = 'src/ui/screens/touch-editor.ts';
const at = (file: string, id: string, family: string, states: readonly string[], cases: readonly string[]): Obligation =>
  ({ key: `${file}#${id}`, family, states, cases });
const ALL = ['upright', 'sideways', 'selected', 'no-space', 'cross'] as const;
const button = (id: string): Obligation => at(E, `control:button#${id}`, 'button', ['upright'], ['touch-editor']);
/** "Arrange controls" (#3247): the editor over the court and its entry in Settings. */
export const obligations: readonly Obligation[] = [
  at(E, 'ui-module', 'screen module', ALL, ['touch-editor']),
  at('src/ui/screens/defs.ts', 'screen:m-touch', 'controls editor', ALL, ['touch-editor']),
  ...['te-cancel', 'te-reset', 'te-mirror', 'te-try', 'te-done', 'te-back'].map(button),
  at(E, 'control:input#te-size', 'slider', ['selected'], ['touch-editor']),
  at(E, 'control:input#te-visibility', 'slider', ['selected'], ['touch-editor']),
  at('src/ui/screens/settings.ts', 'control:button#settings-arrange', 'button', ['ready', 'blocked'], ['settings-arrange']),
];
