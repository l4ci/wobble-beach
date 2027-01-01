import { caseDeclaration, kase } from '../case-declaration.ts';

export const order = 32;
/** Reuse the owning production fixtures, including their event handlers and surrounding selectors. */
export const INTERACTION_CONTROLS = [
  ['button', 'controls-compact', '[data-state="buttons"] .btn:not(.primary):not(.danger):not(:disabled)'],
  ['action', 'game-over-buttons', '.actions button:not(.primary):not(.danger):not(.danger-fill)'],
  ['chip', 'chips-basic', '.chip:not(.on):not(:disabled)'],
  ['tab', 'tab-row', '[role="tab"][aria-selected="false"]'],
  ['dropdown', 'dropdown', '[data-state="closed"] .dd-btn'],
  ['help', 'help-tip', '.helpbtn'],
  ['wardrobe-showcase', 'wardrobe-new', '.inv-tile.locked .inv-main'],
  ['wardrobe', 'wardrobe-owned', '.inv-tile:not(.on):not(.picked) .inv-main'],
  ['item-action', 'wardrobe-variant-bar', '.item-bar-row button:not(.primary):not(.danger)'],
  ['profile', 'home-profile', '.pfpill'],
  ['home-icon', 'home-profile', '.home-icon'],
  ['gold', 'home-profile', '.home-top .gold-chip'],
  ['gear', 'home-pad-navigation', '#settings-button'],
  ['pause', 'pause-overview', '.pause-icons .btn'],
] as const;
export const caseDecls = INTERACTION_CONTROLS.map(([name]) => kase(`interaction-${name}`, 'rest', 'hover', 'pressed'));
export const decl = caseDeclaration(caseDecls);
