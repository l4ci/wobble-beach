import { decl } from './icon-tooltip.decl';
export { order } from './icon-tooltip.decl';
import type { LibraryCase } from '../types';
import { specimen } from '../scaffold';
import { t } from '../../../src/i18n';

const trigger = () => document.getElementById('tooltip-trigger')!;
const close = () => {
  trigger().blur();
  trigger().dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
};

export const iconTooltip: LibraryCase = {
  ...decl('icon-tooltip'), group: 'Controls', presentation: 'atom', cellHeight: 240,
  title: 'Icon tooltip · hover / focus / locked / touch / beside',
  description: 'Production tooltip with a plain specimen trigger. Immediate mouse hover and keyboard focus; Escape and touch dismiss. Text follows the catalog locale. The right-hand pair is a vertical rail: its tooltip opens beside the icon so the neighbour stays reachable (#1322).',
  sources: [{ file: 'src/ui/components/icon-tooltip.ts', symbol: 'mountIconTooltip', selector: '.icon-tooltip' }],
  owners: ['m-step1'],
  capabilities: 'Native pointer and keyboard; the main-screen composition verifies actual icon placement and activation.',
  expectations: [
    { state: 'closed', selector: '#tooltip-trigger', absent: '.icon-tooltip:not([hidden])', act: close },
    { state: 'hover', selector: '.icon-tooltip:not([hidden])', role: 'tooltip', text: () => t('menu.main.inventory'), also: '#tooltip-trigger', act: () => { close(); trigger().dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' })); } },
    { state: 'focus', selector: '.icon-tooltip:not([hidden])', role: 'tooltip', also: '#tooltip-trigger', act: () => { close(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' })); trigger().focus(); } },
    { state: 'locked', selector: '.icon-tooltip:not([hidden])', text: () => t('menu.main.inventoryLockedTitle'), also: '#tooltip-locked', act: () => { close(); document.getElementById('tooltip-locked')!.focus(); } },
    { state: 'escape', selector: '#tooltip-trigger', focused: true, absent: '.icon-tooltip:not([hidden])', act: () => { close(); trigger().focus(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); } },
    { state: 'touch-dismissed', selector: '#tooltip-trigger', absent: '.icon-tooltip:not([hidden])', act: () => { close(); trigger().dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' })); trigger().focus(); trigger().click(); } },
    { state: 'beside', selector: '.icon-tooltip[data-placement="beside"]:not([hidden])', role: 'tooltip', text: () => t('menu.news.icon'), also: '#tooltip-rail-replays', act: () => { close(); document.getElementById('tooltip-rail-news')!.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' })); } },
  ],
  async mount({ card }) {
    const { mountIconTooltip } = await import('../../../src/ui/components/icon-tooltip');
    const root = specimen(card, 'Icon tooltip');
    root.style.cssText = 'position:relative;min-height:180px';
    for (const locked of [false, true]) {
      const button = document.createElement('button');
      button.id = locked ? 'tooltip-locked' : 'tooltip-trigger';
      button.style.cssText = `position:absolute;top:80px;left:${locked ? 130 : 0}px`;
      button.className = 'chip'; button.textContent = locked ? 'Locked' : 'Icon';
      button.setAttribute('aria-label', t('menu.main.inventory'));
      if (locked) button.setAttribute('aria-disabled', 'true');
      root.append(button);
      mountIconTooltip(button, { text: () => t(locked ? 'menu.main.inventoryLockedTitle' : 'menu.main.inventory') });
    }
    // Two stacked rail icons, as on the home rail: the tooltip sits beside, never over the neighbour.
    for (const [index, key] of (['menu.news.icon', 'menu.main.replays'] as const).entries()) {
      const button = document.createElement('button');
      button.id = index ? 'tooltip-rail-replays' : 'tooltip-rail-news';
      button.style.cssText = `position:absolute;top:${40 + index * 48}px;right:0`;
      button.className = 'chip'; button.textContent = index ? 'R' : 'N';
      button.setAttribute('aria-label', t(key));
      root.append(button);
      mountIconTooltip(button, { placement: 'beside', text: () => t(key) });
    }
  },
};

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = [iconTooltip];
