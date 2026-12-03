import { caseDeclaration, kase } from '../case-declaration.ts';

export const order = 31;
/** Source cases supply canonical templates, factories, handlers and safe fixture ports. */
export const INTERACTION_CONTROLS = [
  ['button', 'controls-compact', '[data-state="buttons"] .btn:not(.primary):not(.danger):not(:disabled)'],
  ['chip', 'chips-basic', '.chip:not(.on):not(:disabled)'],
  ['tab', 'tab-row', '[role=tab][aria-selected=false]'],
  ['dropdown', 'dropdown', '.dd-btn:not(:disabled)'],
  ['help', 'help-tip', '.helpbtn'],
  ['shop-tile', 'shop-featured-in-season', '.shopitem:not(.on):not(.owned)'],
  ['wardrobe-tile', 'wardrobe-owned', '.inv-tile:not(.on) .inv-main'],
  ['item-button', 'wardrobe-preview-purchase', '.item-bar-cancel'],
  ['profile', 'home-profile', '.pfpill'],
  ['home-icon', 'home-profile', '.home-icon'],
  ['gold', 'home-profile', '.home-top .gold-chip'],
  ['settings', 'settings-default', '#settings-button'],
  ['pause', 'pause-actions', '#p-settings'],
] as const;
export const caseDecls = INTERACTION_CONTROLS.map(([name]) => kase(`interaction-${name}`, 'rest', 'hover', 'press'));
export const decl = caseDeclaration(caseDecls);
