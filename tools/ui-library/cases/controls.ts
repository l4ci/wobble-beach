import type { LibraryCase } from '../types';
import { specimen } from '../scaffold';

const chipsSource = [{ file: 'src/ui/components/chips.ts', symbol: 'chips', selector: '.chip' }];
const tipButton = (): HTMLButtonElement => document.querySelector('.helpbtn') as HTMLButtonElement;
/** Escape closes an open tip (sticky or hover) through the production handler; mouseleave covers the hover-only case. */
function closeTip(): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  tipButton().dispatchEvent(new MouseEvent('mouseleave'));
}
const chipMeta = { group: 'Controls', presentation: 'atom', sources: chipsSource, owners: ['m-settings', 'm-step2', 'm-profile'], capabilities: 'Native browser keyboard/pointer; no simulated device facts.' } as const;
export const controls: LibraryCase[] = [
  {
    ...chipMeta, id: 'chips-basic', title: 'Chips · selected / disabled / keyboard',
    description: 'Real chips() normal, selected and native-disabled options. Enter/Space use the button’s native click. The fixture rerenders the selected value.',
    states: ['normal', 'selected', 'native-disabled', 'keyboard'],
    expectations: [
      // Keyboard operability at mount: a real, enabled, tab-reachable button. Enter/Space is driven by catalog.spec.ts.
      { state: 'keyboard', selector: 'button.chip:not(:disabled):not([tabindex="-1"])', role: 'button' },
      { state: 'normal', selector: 'button.chip:not(.on):not(:disabled)', role: 'button' },
      { state: 'selected', selector: 'button.chip.on', role: 'button' },
      { state: 'native-disabled', selector: 'button.chip:disabled' },
    ],
    async mount({ card, emit }) {
      const { chips } = await import('../../../src/ui/components/chips');
      const { t, getLang } = await import('../../../src/i18n');
      const root = specimen(card, 'chips()');
      const row = document.createElement('div'); row.className = 'row';
      const host = document.createElement('div'); host.className = 'chips'; row.append(host); root.append(row);
      let value = false;
      const render = () => chips<boolean | 'taken'>(host, [
        { value: false, label: t('screens.common.off') }, { value: true, label: t('screens.settings.sound.on') },
        { value: 'taken', label: getLang() === 'de' ? 'Belegt' : 'Taken', disabled: true },
      ], value, next => { if (typeof next === 'boolean') value = next; emit({ name: 'chip.pick', value: next }); render(); });
      render();
    },
  },
  {
    ...chipMeta, id: 'chips-locked', title: 'Chips · locked', states: ['locked', 'selected'],
    expectations: [{ state: 'locked', selector: '.chips.locked' }, { state: 'selected', selector: '.chips.locked .chip.on' }],
    description: 'Current .chips.locked styling blocks pointer events. It does not set native disabled; keyboard behavior is intentionally left visible for later review.',
    async mount({ card, emit }) {
      const { chips } = await import('../../../src/ui/components/chips');
      const { t } = await import('../../../src/i18n');
      const root = specimen(card, 'chips() · locked');
      const host = document.createElement('div'); host.className = 'chips'; root.append(host);
      chips(host, [{ value: false, label: t('screens.common.off') }, { value: true, label: t('screens.settings.sound.on') }], false,
        value => emit({ name: 'locked.keyboard-pick', value }), true);
    },
  },
  {
    ...chipMeta, id: 'chips-colors', title: 'Chips · colors / random', states: ['color', 'random', 'native-disabled'],
    sources: [...chipsSource, { file: 'src/ui/components/color-options.ts', symbol: 'colorOptions', selector: '.sw .chip.rnd' }],
    expectations: [
      { state: 'color', selector: '.sw .chip:not(.rnd):not(:disabled)' }, { state: 'random', selector: '.sw .chip.rnd.on' }, { state: 'native-disabled', selector: '.sw button:disabled' },
    ],
    description: 'Production colorOptions() enumerates the current COLORS registry, including random and the already-taken blue option.',
    async mount(fixture) {
      const [{ chips }, { colorOptions }, { COLORS }] = await Promise.all([
        import('../../../src/ui/components/chips'), import('../../../src/ui/components/color-options'), import('../../../src/data/colors'),
      ]);
      const root = specimen(fixture.card, 'colorOptions()');
      const host = document.createElement('div'); host.className = 'chips sw'; root.append(host);
      let selected: string = 'random';
      const render = () => chips(host, colorOptions(Object.keys(COLORS) as (keyof typeof COLORS)[], 'Blau'), selected, value => { selected = value; fixture.emit({ name: 'color.pick', value }); render(); });
      render();
    },
  },
  ...(['help-tip', 'help-tip-upward'] as const).map((id): LibraryCase => ({
    id, group: 'Controls', presentation: 'atom', cellHeight: id === 'help-tip-upward' ? 300 : undefined, title: id === 'help-tip' ? 'Help tip · closed / hover / sticky / Escape' : 'Help tip · upward',
    description: 'Real mountHelpTip() in the production .row.tipped context. Use pointer hover, button click or Enter, outside click and Escape. Upward placement follows actual viewport geometry.',
    sources: [{ file: 'src/ui/components/help-tip.ts', symbol: 'mountHelpTip', selector: '.helpbtn / .helppanel' }],
    owners: ['m-settings'], states: id === 'help-tip' ? ['closed', 'hover', 'sticky', 'outside-click', 'keyboard-activate', 'escape'] : ['upward'],
    // Pointer and keyboard states are driven with the same DOM events the browser raises, from a closed tip.
    expectations: id === 'help-tip' ? [
      { state: 'closed', selector: '[role="tooltip"][hidden]', also: '.helpbtn', act: closeTip },
      { state: 'hover', selector: '[role="tooltip"]:not([hidden])', also: '.helpbtn', act: () => { closeTip(); tipButton().dispatchEvent(new MouseEvent('mouseenter')); } },
      { state: 'sticky', selector: '[role="tooltip"]:not([hidden])', also: '.helpbtn[aria-expanded="true"]', act: () => { closeTip(); tipButton().click(); tipButton().dispatchEvent(new MouseEvent('mouseleave')); } },
      { state: 'outside-click', selector: '[role="tooltip"][hidden]', also: '.helpbtn', act: () => { closeTip(); tipButton().click(); document.body.click(); } },
      { state: 'keyboard-activate', selector: '.helpbtn[aria-expanded="true"]', focused: true, also: '[role="tooltip"]', act: () => { closeTip(); tipButton().focus(); tipButton().click(); } },
      { state: 'escape', selector: '.helpbtn[aria-expanded="false"]', focused: true, act: () => { closeTip(); tipButton().focus(); tipButton().click(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); } },
    ] : [{ state: 'upward', selector: '[role="tooltip"].up:not([hidden])', also: '.helpbtn', act: () => { closeTip(); tipButton().click(); } }],
    capabilities: 'Actual browser pointer and keyboard; upward host is positioned near the viewport bottom by the specimen.',
    async mount({ card }) {
      const { mountHelpTip } = await import('../../../src/ui/components/help-tip');
      const root = specimen(card, 'mountHelpTip()');
      if (id === 'help-tip') root.style.minHeight = '240px';
      const row = document.createElement('div'); row.className = 'row tipped';
      const host = document.createElement('span'); row.append(host); root.append(row);
      if (id === 'help-tip-upward') {
        row.style.cssText = 'position:fixed;bottom:28px;left:24px;width:min(340px,calc(100vw - 48px))';
      }
      mountHelpTip(host, { label: 'screens.settings.puristQuestion', text: 'screens.settings.puristHelp' });
    },
  })),
];
