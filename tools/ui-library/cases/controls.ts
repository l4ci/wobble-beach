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
        { value: false, label: t('screens.common.off') }, { value: true, label: t('screens.common.on') },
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
      chips(host, [{ value: false, label: t('screens.common.off') }, { value: true, label: t('screens.common.on') }], false,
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
  {
    id: 'toggle-switch', group: 'Controls', presentation: 'atom', owners: ['m-settings'], cellHeight: 120,
    title: 'Toggle switch · off / on / focus / pressed / disabled / English',
    description: 'Real toggleSwitch() atoms from the production factory and controls.css, one per state. Focus and pressed use the stylesheet’s `.focus` and `.pressed` helper classes; the click toggle runs through the production handler.',
    sources: [{ file: 'src/ui/components/toggle-switch.ts', symbol: 'toggleSwitch', selector: '.swt' }],
    states: ['off', 'on', 'focus-off', 'focus-on', 'pressed', 'disabled-off', 'disabled-on', 'locale-en'],
    capabilities: 'Native button keyboard and pointer; role="switch" with aria-checked.',
    expectations: [
      { state: 'off', selector: '[data-state="off"] .swt[aria-checked="false"]', role: 'switch', text: 'Aus' },
      { state: 'on', selector: '[data-state="on"] .swt[aria-checked="true"]', role: 'switch', text: 'An' },
      { state: 'focus-off', selector: '[data-state="focus-off"] .swt.focus[aria-checked="false"]' },
      { state: 'focus-on', selector: '[data-state="focus-on"] .swt.focus[aria-checked="true"]' },
      { state: 'pressed', selector: '[data-state="pressed"] .swt.pressed' },
      { state: 'disabled-off', selector: '[data-state="disabled-off"] .swt:disabled[aria-checked="false"]' },
      { state: 'disabled-on', selector: '[data-state="disabled-on"] .swt:disabled[aria-checked="true"]' },
      { state: 'locale-en', selector: '[data-state="locale-en"] .swt[aria-checked="true"]', text: 'On' },
    ],
    async mount({ card, emit }) {
      const [{ toggleSwitch }, { setLang, getLang }] = await Promise.all([import('../../../src/ui/components/toggle-switch'), import('../../../src/i18n')]);
      const root = specimen(card, 'toggleSwitch()');
      const grid = document.createElement('div'); Object.assign(grid.style, { display: 'flex', flexWrap: 'wrap', gap: '24px 32px', padding: '12px' });
      root.append(grid);
      const add = (state: string, checked: boolean, cls = '', disabled = false, lang?: 'en'): void => {
        const cell = document.createElement('div'); cell.dataset.state = state;
        Object.assign(cell.style, { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' });
        const label = document.createElement('span'); label.textContent = state; Object.assign(label.style, { font: '600 12px Fredoka, system-ui, sans-serif', color: '#1d2340' });
        const host = document.createElement('span'); host.className = 'swhost';
        const before = getLang();
        if (lang) setLang(lang);
        const b = toggleSwitch(host, checked, value => emit({ name: 'switch.change', value }), { disabled });
        if (lang) setLang(before);
        if (cls) b.classList.add(cls);
        b.setAttribute('aria-label', state);
        cell.append(host, label); grid.append(cell);
      };
      add('off', false); add('on', true); add('focus-off', false, 'focus'); add('focus-on', true, 'focus'); add('pressed', false, 'pressed');
      add('disabled-off', false, '', true); add('disabled-on', true, '', true); add('locale-en', true, '', false, 'en');
    },
  },
  {
    id: 'tab-row', group: 'Controls', presentation: 'atom', owners: ['m-profile', 'm-stats'], cellHeight: 120,
    title: 'Tab row · first / second active / focus / English / three tabs',
    description: 'Real tabRow() segment pills from the production factory and controls.css. Clicking or using the arrow keys switches the selection through the production handlers.',
    sources: [{ file: 'src/ui/components/tab-row.ts', symbol: 'tabRow', selector: '.tabrow [role="tab"]' }],
    states: ['first-active', 'second-active', 'focus-inactive', 'focus-active', 'locale-en', 'three-tabs'],
    capabilities: 'Native button keyboard and pointer; role="tablist"/"tab", roving tabindex, arrow keys, Home and End.',
    expectations: [
      { state: 'first-active', selector: '[data-state="first-active"] .tabrow [role="tab"][aria-selected="true"]', role: 'tab', text: 'Profil' },
      { state: 'second-active', selector: '[data-state="second-active"] .tabrow [role="tab"][aria-selected="true"]', text: 'Konto' },
      { state: 'focus-inactive', selector: '[data-state="focus-inactive"] [role="tab"][aria-selected="false"].focus' },
      { state: 'focus-active', selector: '[data-state="focus-active"] [role="tab"][aria-selected="true"].focus' },
      { state: 'locale-en', selector: '[data-state="locale-en"] [role="tab"][aria-selected="true"]', text: 'Stats' },
      { state: 'three-tabs', selector: '[data-state="three-tabs"] .tabrow', absent: '[data-state="three-tabs"] .tabrow [role="tab"]:nth-child(4)' },
    ],
    async mount({ card, emit }) {
      const { tabRow } = await import('../../../src/ui/components/tab-row');
      const root = specimen(card, 'tabRow()');
      const grid = document.createElement('div'); Object.assign(grid.style, { display: 'flex', flexWrap: 'wrap', gap: '24px 32px', padding: '12px' });
      root.append(grid);
      const add = (state: string, labels: string[], active: number, focusIndex = -1): void => {
        const cell = document.createElement('div'); cell.dataset.state = state;
        Object.assign(cell.style, { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '8px' });
        const label = document.createElement('span'); label.textContent = state; Object.assign(label.style, { font: '600 12px Fredoka, system-ui, sans-serif', color: '#1d2340' });
        const host = document.createElement('div');
        const tabs = labels.map((text, i) => ({ id: String(i), label: text }));
        const draw = (id: string): void => tabRow(host, tabs, id, next => { emit({ name: 'tab.select', value: next }); draw(next); });
        draw(String(active));
        if (focusIndex >= 0) host.children[focusIndex].classList.add('focus');
        cell.append(host, label); grid.append(cell);
      };
      add('first-active', ['Profil', 'Konto'], 0); add('second-active', ['Profil', 'Konto'], 1);
      add('focus-inactive', ['Profil', 'Konto'], 0, 1); add('focus-active', ['Profil', 'Konto'], 0, 0);
      add('locale-en', ['Stats', 'Badges'], 0); add('three-tabs', ['Profil', 'Konto', 'Geräte'], 1);
    },
  },
  {
    id: 'menu-header', group: 'Controls', presentation: 'atom', owners: ['m-sub', 'm-news', 'm-settings'], cellHeight: 120,
    title: 'Menu header · back pill with title / back only / English',
    description: 'Real menuHeader() markup from the production factory with the card stylesheet: the top-left Back pill and the left-aligned title. Every card screen builds its header with this factory.',
    sources: [{ file: 'src/ui/components/menu-header.ts', symbol: 'menuHeader', selector: '.mhead .back' }],
    states: ['back-with-title', 'back-only', 'locale-en'],
    capabilities: 'Native button keyboard and pointer; the Back click is reported as an event, no screen navigation runs.',
    expectations: [
      { state: 'back-with-title', selector: '[data-state="back-with-title"] .mhead button.back', role: 'button', text: 'Zurück' },
      { state: 'back-only', selector: '[data-state="back-only"] .mhead button.back', absent: '[data-state="back-only"] .mhead .mtitle' },
      { state: 'locale-en', selector: '[data-state="locale-en"] .mhead button.back', text: 'Back' },
    ],
    async mount({ card, emit }) {
      const [{ menuHeader }, { applyI18n }, { setLang, getLang }] = await Promise.all([
        import('../../../src/ui/components/menu-header'), import('../../../src/ui/i18n-dom'), import('../../../src/i18n'),
      ]);
      const root = specimen(card, 'menuHeader()');
      const grid = document.createElement('div'); Object.assign(grid.style, { display: 'flex', flexWrap: 'wrap', gap: '24px 32px', padding: '12px' });
      root.append(grid);
      const add = (state: string, markup: string, lang?: 'en'): void => {
        const cell = document.createElement('div'); cell.dataset.state = state;
        Object.assign(cell.style, { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '8px', minWidth: '260px' });
        const label = document.createElement('span'); label.textContent = state; Object.assign(label.style, { font: '600 12px Fredoka, system-ui, sans-serif', color: '#1d2340' });
        const host = document.createElement('div'); host.className = 'cv'; host.innerHTML = markup;
        const previous = getLang();
        if (lang) setLang(lang);
        applyI18n(host);
        if (lang) setLang(previous);
        host.querySelector('.back')?.addEventListener('click', () => emit({ name: 'menu-header.back', value: state }));
        cell.append(host, label); grid.append(cell);
      };
      add('back-with-title', menuHeader({ backId: 'specimen-back', titleId: 'specimen-title', title: 'screens.title.settings' }));
      add('back-only', menuHeader({ backId: 'specimen-back-only' }));
      add('locale-en', menuHeader({ backId: 'specimen-back-en', titleId: 'specimen-title-en', title: 'screens.title.settings' }), 'en');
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
