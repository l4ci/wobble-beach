import { decl } from './controls.decl';
export { order } from './controls.decl';
import type { LibraryCase } from '../types';
import { specimen } from '../scaffold';
import { t } from '../../../src/i18n';
import type { DropdownOption } from '../../../src/ui/components/dropdown';

const chipsSource = [{ file: 'src/ui/components/chips.ts', symbol: 'chips', selector: '.chip' }];
const tipButton = (): HTMLButtonElement => document.querySelector('.helpbtn') as HTMLButtonElement;
/** Escape closes an open tip (sticky or hover) through the production handler; mouseleave covers the hover-only case. */
function closeTip(): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  tipButton().dispatchEvent(new MouseEvent('mouseleave'));
}
const chipMeta = { group: 'Controls', presentation: 'atom', sources: chipsSource, owners: ['m-settings', 'm-step2', 'm-profile'], capabilities: 'Native browser keyboard/pointer; no simulated device facts.' } as const;
const closeDropdowns = (): void => { document.querySelectorAll<HTMLButtonElement>('.dd-btn[aria-expanded="true"]').forEach(b => b.click()); };
const openDropdown = (state: string): void => { document.querySelector<HTMLButtonElement>(`[data-state="${state}"] .dd-btn`)?.click(); };
let backKeyboard: import('../../../src/ui/keyboard-nav').MenuKeyboard | null = null;
/** Back control states start from rest: no helper class, no focus, no `kb` ring. */
function resetBack(): HTMLElement {
  const x = document.getElementById('back-x')!;
  x.classList.remove('hover', 'pressed'); x.blur();
  document.getElementById('menu')!.classList.remove('kb');
  backKeyboard?.noteInput('other');
  return x;
}
export const controls: LibraryCase[] = [
  {
    ...chipMeta, ...decl('device-options'), atomLayout: 'single-sheet', title: 'Device chips · saved but unavailable',
    description: 'Production profile, match and tournament builders with a saved keyboard on a touch-only device; the profile keeps its live touch fallback. The last row shows all available inputs.',
    sources: [...chipsSource,
      { file: 'src/ui/components/device-options.ts', symbol: 'profileDeviceOptions / localCoopDeviceOptions / deviceOptions', selector: '.chip' },
      { file: 'src/ui/components/input-selection.ts', symbol: 'inputSelectionChips / deviceSelectionChips', selector: '.chip' }],
    capabilities: 'Fixture: touch-only without Gamepad API; saved WASD. The available row has every capability and one connected pad.',
    expectations: [
      ...['profile', 'match', 'tournament'].map(screen => ({ state: `unavailable-${screen}`, selector: `#device-${screen} button:disabled`, text: 'WASD' })),
      { state: 'available', selector: '#device-available button:nth-child(6):not(:disabled)', text: () => t('screens.device.tilt') },
    ],
    async mount({ card, emit }) {
      const [{ chips }, { profileDeviceOptions, localCoopDeviceOptions, deviceOptions }, { inputSelectionChips, deviceSelectionChips }] = await Promise.all([
        import('../../../src/ui/components/chips'), import('../../../src/ui/components/device-options'),
        import('../../../src/ui/components/input-selection'),
      ]);
      const root = specimen(card, 'Device chips');
      const host = (screen: string): HTMLElement => {
        const label = document.createElement('p'); label.textContent = screen; root.append(label);
        const row = document.createElement('div'); row.className = 'chips'; row.id = `device-${screen}`; root.append(row); return row;
      };
      const ctx = { hasFine: false, hasCoarse: true, hasTilt: false, hasGamepadApi: false,
        deviceEnv: () => ({ gamepads: 0, coarseOnly: true, shortSide: 400 }),
        actions: { requestTilt: async () => false }, query: { tiltDenied: false },
      };
      inputSelectionChips(host('profile'), ctx, ['wasd'], value => emit({ name: 'profile.inputs', value }));
      deviceSelectionChips(host('match'), ctx, deviceOptions({ ...ctx, session: { mode: 'bot', devs: ['wasd', 'arrows'] } }, 0), 'wasd', value => emit({ name: 'match.device', value }), () => true);
      deviceSelectionChips(host('tournament'), ctx, localCoopDeviceOptions(ctx, 'wasd'), 'wasd', value => emit({ name: 'tournament.device', value }), () => true);
      chips(host('available'), profileDeviceOptions({ hasFine: true, hasCoarse: true, hasTilt: true,
        deviceEnv: () => ({ gamepads: 1, coarseOnly: false, shortSide: 800 }) }), 'wasd', value => emit({ name: 'available.device', value }));
    },
  },
  {
    ...chipMeta, ...decl('chips-basic'), title: 'Chips · selected / disabled / keyboard',
    description: 'Real chips() normal, selected and native-disabled options. Enter/Space use the button’s native click. The fixture rerenders the selected value.',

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
    ...chipMeta, ...decl('chips-locked'), title: 'Chips · locked',
    expectations: [{ state: 'locked', selector: '.chips.locked' }, { state: 'selected', selector: '.chips.locked .chip.on' }],
    description: 'A .chips.locked group (the pause, a running bracket) never picks: its styling blocks the pointer, and chips() ignores Enter, Space and a scripted click (the menu keyboard and the pad confirm). The chips stay focusable, not native disabled, so the value can still be read.',
    async mount({ card, emit }) {
      const { chips } = await import('../../../src/ui/components/chips');
      const { t } = await import('../../../src/i18n');
      const root = specimen(card, 'chips() · locked');
      const host = document.createElement('div'); host.className = 'chips'; root.append(host);
      chips(host, [{ value: false, label: t('screens.common.off') }, { value: true, label: t('screens.common.on') }], false,
        value => emit({ name: 'locked.pick', value }), true);
    },
  },
  {
    ...chipMeta, ...decl('chips-colors'), title: 'Chips · colors / random',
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
    ...decl('toggle-switch'), group: 'Controls', presentation: 'atom', owners: ['m-settings'], cellHeight: 120,
    title: 'Toggle switch · off / on / focus / pressed / disabled / English',
    description: 'Real toggleSwitch() atoms from the production factory and controls.css, one per state. Focus and pressed use the stylesheet’s `.focus` and `.pressed` helper classes; the click toggle runs through the production handler.',
    sources: [{ file: 'src/ui/components/toggle-switch.ts', symbol: 'toggleSwitch', selector: '.swt' }],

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
      const [{ toggleSwitch }, { setLang, getLang, loadLang }] = await Promise.all([import('../../../src/ui/components/toggle-switch'), import('../../../src/i18n')]);
      await Promise.all([loadLang('de'), loadLang('en')]);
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
    ...decl('back-control'), group: 'Controls', presentation: 'atom', cellHeight: 120,
    owners: ['m-sub', 'm-step2', 'm-tour', 'm-online', 'm-online-status', 'm-settings', 'm-profile', 'm-player', 'm-inventory', 'm-credits', 'm-news', 'm-quests-screen', 'm-replays', 'm-leaderboard', 'm-career', 'm-admin', 'm-notfound', 'm-onboard', 'm-replay-viewer'],
    title: 'Back control · default / hover / pressed / keyboard focus / pad focus (#2309)',
    description: 'The one Back control of the menu screens: the close X from the production closeButton() factory and controls.css, on an `.xhost` frame as on the play screen (a card wears the same X at its panel corner). Hover and pressed use the stylesheet’s `.hover` and `.pressed` helper classes; keyboard and pad focus come from the production menu keyboard (an arrow key, a pad move), which sets the `kb` focus ring.',
    sources: [{ file: 'src/ui/components/close-button.ts', symbol: 'closeButton', selector: '.pclose' }],
    capabilities: 'Native button keyboard and pointer; the menu keyboard and pad move the focus. Escape and pad B click the screen’s Back control through menuBack, proven by each screen’s spec.',
    expectations: [
      { state: 'default', selector: '#back-x:not(.hover):not(.pressed)', role: 'button', text: () => t('menu.back'), act: () => { resetBack(); } },
      { state: 'hover', selector: '#back-x.hover', act: () => { resetBack().classList.add('hover'); } },
      { state: 'pressed', selector: '#back-x.hover.pressed', act: () => { resetBack().classList.add('hover', 'pressed'); } },
      { state: 'focus-keyboard', selector: '#menu.kb #back-x', focused: true, act: () => { resetBack(); backKeyboard!.menuKey(new KeyboardEvent('keydown', { code: 'ArrowDown' })); } },
      { state: 'focus-pad', selector: '#menu.kb #back-x', focused: true, act: () => { resetBack(); backKeyboard!.menuAction('down'); } },
    ],
    async mount() {
      const [{ closeButton }, { createMenuKeyboard }] = await Promise.all([import('../../../src/ui/components/close-button'), import('../../../src/ui/keyboard-nav')]);
      const menu = document.getElementById('menu')!;
      const host = document.createElement('div'); host.id = 'back-host'; host.className = 'xhost';
      // The X sits 16 px above and 12 px beyond its frame's corner: the frame leaves that room on the white sheet.
      Object.assign(host.style, { position: 'relative', width: '96px', height: '48px', margin: '32px 32px 16px' });
      host.innerHTML = closeButton('back-x', 'menu.back');
      menu.append(host);
      const router = { visible: () => host.id, primaryOf: () => null } as unknown as import('../../../src/ui/router').ScreenRouter;
      backKeyboard = createMenuKeyboard(menu, router);
    },
  },
  {
    ...decl('visibility-choice'), group: 'Controls', presentation: 'atom', owners: ['m-profile'], cellHeight: 120,
    title: 'Visibility choice · Public / Friends / Private / locked / English',
    description: 'Real visibilityChoice() atoms (#2325 T3): Public, Friends (#2326) or Private as one joined strip from the production choiceStrip() factory, in place of the former "Hide me" switch on the profile settings. The selected option carries `aria-pressed="true"`; locked (a write in flight, or no entry read yet) keeps the options readable but picks nothing. A click on another option emits `visibility.pick`.',
    sources: [{ file: 'src/ui/components/visibility-choice.ts', symbol: 'visibilityChoice', selector: '.strip-opt' }, { file: 'src/ui/components/choice-strip.ts', symbol: 'choiceStrip', selector: '.strip' }],
    capabilities: 'Native button keyboard and pointer; a role="group" host named by its label, options with aria-pressed.',
    expectations: [
      { state: 'public', selector: '[data-state="public"] .strip-opt:nth-child(1)[aria-pressed="true"]', text: 'Öffentlich', also: '[data-state="public"] .strip-opt:nth-child(2)[aria-pressed="false"]' },
      { state: 'friends', selector: '[data-state="friends"] .strip-opt:nth-child(2)[aria-pressed="true"]', text: 'Freunde', also: '[data-state="friends"] .strip-opt:nth-child(3)[aria-pressed="false"]' },
      { state: 'private', selector: '[data-state="private"] .strip-opt:nth-child(3)[aria-pressed="true"]', text: 'Privat', also: '[data-state="private"] .strip-opt:nth-child(1)[aria-pressed="false"]' },
      { state: 'locked', selector: '[data-state="locked"] .strip.locked .strip-opt:nth-child(1)[aria-pressed="true"][aria-disabled="true"]' },
      { state: 'locale-en', selector: '[data-state="locale-en"] .strip-opt:nth-child(3)[aria-pressed="true"]', text: 'Private', also: '[data-state="locale-en"] .strip-opt:nth-child(1)' },
    ],
    async mount({ card, emit }) {
      const [{ visibilityChoice }, { setLang, getLang, loadLang }] = await Promise.all([import('../../../src/ui/components/visibility-choice'), import('../../../src/i18n')]);
      await Promise.all([loadLang('de'), loadLang('en')]);
      const root = specimen(card, 'visibilityChoice()');
      const grid = document.createElement('div'); Object.assign(grid.style, { display: 'flex', flexWrap: 'wrap', gap: '24px 32px', padding: '12px' });
      root.append(grid);
      const add = (state: string, value: 'public' | 'friends' | 'private', locked = false, lang?: 'en'): void => {
        const cell = document.createElement('div'); cell.dataset.state = state;
        Object.assign(cell.style, { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' });
        const label = document.createElement('span'); label.textContent = state; Object.assign(label.style, { font: '600 12px Fredoka, system-ui, sans-serif', color: '#1d2340' });
        label.id = `visibility-${state}`;
        const host = document.createElement('span');
        const before = getLang();
        if (lang) setLang(lang);
        visibilityChoice(host, value, v => emit({ name: 'visibility.pick', value: v }), label.id, locked);
        if (lang) setLang(before);
        cell.append(host, label); grid.append(cell);
      };
      add('public', 'public'); add('friends', 'friends'); add('private', 'private'); add('locked', 'public', true); add('locale-en', 'private', false, 'en');
    },
  },
  {
    ...decl('dropdown'), group: 'Controls', presentation: 'atom', atomLayout: 'single-sheet', owners: ['m-settings'],
    title: 'Dropdown · 32px closed / open / selected / disabled / long list / long label / with icons / focus',
    description: 'Real dropdown() from the production factory and controls.css, one per state. The closed control is 32px high (--ctl-h) and draws the select chevron (--select-chevron). The open states are driven through the production click handler; Enter, Space, arrows, Home, End, typing, Escape and Tab run through the production key handler. With an icon per option (#1204) the closed control shows icon, name and chevron, and every row shows icon and name; the current row carries a check. Text-only options render as before. Focus uses the stylesheet’s `.focus` helper: the border takes the magenta focus colour, no ring (#2321).',
    sources: [{ file: 'src/ui/components/dropdown.ts', symbol: 'dropdown', selector: '.dd-btn' }],

    capabilities: 'Native button focus and pointer; select-only combobox (role="combobox", aria-expanded, aria-activedescendant) with a role="listbox" popup that is fixed to the viewport and scrolls in the room left.',
    expectations: [
      { state: 'closed', selector: '[data-state="closed"] .dd-btn[role="combobox"][aria-expanded="false"]', role: 'combobox', act: closeDropdowns },
      { state: 'open', selector: '[data-state="open"] .dd-btn[aria-expanded="true"]', also: '[data-state="open"] .dd-list:not([hidden]) [role="option"][aria-selected="true"]', act: () => { closeDropdowns(); openDropdown('open'); } },
      { state: 'selected', selector: '[data-state="selected"] .dd-btn .dd-val', text: 'Deutsch', act: closeDropdowns },
      { state: 'disabled', selector: '[data-state="disabled"] .dd-btn:disabled', act: closeDropdowns },
      { state: 'long-list', selector: '[data-state="long-list"] .dd-btn[aria-expanded="true"]', also: '[data-state="long-list"] .dd-list [role="option"]:nth-child(20)', act: () => { closeDropdowns(); openDropdown('long-list'); } },
      { state: 'long-label', selector: '[data-state="long-label"] .dd-btn .dd-val', act: closeDropdowns },
      { state: 'with-icons', selector: '[data-state="with-icons"] .dd.dd-icons .dd-btn .dd-val .dd-ic[data-icon="device:gamepad"] svg', act: closeDropdowns },
      { state: 'with-icons-open', selector: '[data-state="with-icons-open"] .dd-btn[aria-expanded="true"]', also: '[data-state="with-icons-open"] .dd-list:not([hidden]) [role="option"][aria-selected="true"] .dd-check:not([hidden])', act: () => { closeDropdowns(); openDropdown('with-icons-open'); } },
      { state: 'focus', selector: '[data-state="focus"] .dd-btn.focus[aria-expanded="false"]', act: closeDropdowns },
    ],
    async mount({ card, emit }) {
      const { dropdown } = await import('../../../src/ui/components/dropdown');
      const { registry: devices } = await import('../../../src/render/icons/device-registry');
      const root = specimen(card, 'dropdown()');
      const grid = document.createElement('div'); Object.assign(grid.style, { display: 'flex', flexWrap: 'wrap', gap: '24px 32px', padding: '12px' });
      root.append(grid);
      const short = [{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }, { value: 'fr', label: 'Français' }];
      const long = Array.from({ length: 30 }, (_, i) => ({ value: `o${i}`, label: `Option ${i + 1}` }));
      const longLabels = [{ value: 'a', label: 'Ein sehr langer Name, der nicht in die Auswahl passt und gekürzt werden muss' }, ...short];
      const withIcons: DropdownOption<string>[] = (['keyboard', 'gamepad', 'touch', 'mouse', 'tilt'] as const).map(d => ({ value: d, label: { keyboard: 'Tastatur', gamepad: 'Gamepad', touch: 'Touch', mouse: 'Maus', tilt: 'Neigen' }[d], icon: { id: `device:${d}`, registry: devices } }));
      const add = (state: string, options: DropdownOption<string>[], value: string, disabled = false, helper = ''): void => {
        const cell = document.createElement('div'); cell.dataset.state = state;
        Object.assign(cell.style, { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '8px', maxWidth: '260px' });
        const label = document.createElement('span'); label.textContent = state; Object.assign(label.style, { font: '600 12px Fredoka, system-ui, sans-serif', color: '#1d2340' });
        const host = document.createElement('div');
        const draw = (v: string): void => { dropdown(host, options, v, next => { emit({ name: 'dropdown.pick', value: next }); v = next; }, { ariaLabel: state, disabled }); };
        draw(value);
        if (helper) host.querySelector('.dd-btn')!.classList.add(helper);
        cell.append(host, label); grid.append(cell);
      };
      add('closed', short, 'de'); add('open', short, 'en'); add('selected', short, 'de'); add('disabled', short, 'en', true);
      add('long-list', long, 'o3'); add('long-label', longLabels, 'a');
      add('with-icons', withIcons, 'gamepad'); add('with-icons-open', withIcons, 'touch'); add('focus', short, 'de', false, 'focus');
    },
  },
  {
    ...decl('controls-compact'), group: 'Controls', presentation: 'atom', owners: ['m-settings', 'm-profile'], cellHeight: 360,
    title: 'Compact controls · every control 32px, 8px gaps (#1114) · focus (#2321)',
    description: 'Button, primary, danger, disabled, chip, tab row, switch, help button, range, swatch, ball chip, number input and a long German label, drawn by the production factories and controls.css. Each is 32px high; the painted box is the touch target. The focus row puts the stylesheet’s `.focus` helper on a button, a primary button, a chip, a selected chip, a text input, the help button and the close X: each border takes the one magenta focus colour, with no ring.',
    sources: [{ file: 'src/ui/components/chips.ts', symbol: 'chips', selector: '.chip' }, { file: 'src/ui/components/toggle-switch.ts', symbol: 'toggleSwitch', selector: '.swt' }, { file: 'src/ui/components/tab-row.ts', symbol: 'tabRow', selector: '.tabrow' }],

    capabilities: 'Native browser keyboard and pointer.',
    expectations: [
      { state: 'buttons', selector: '[data-state="buttons"] .btn.primary' }, { state: 'buttons', selector: '[data-state="buttons"] .btn.danger' }, { state: 'buttons', selector: '[data-state="buttons"] .btn.danger-fill' }, { state: 'buttons', selector: '[data-state="buttons"] .btn:disabled' },
      { state: 'chips', selector: '[data-state="chips"] .chip.on' }, { state: 'tabs', selector: '[data-state="tabs"] .tabrow [role="tab"][aria-selected="true"]', role: 'tab' },
      { state: 'switch', selector: '[data-state="switch"] .swt[aria-checked="true"]', role: 'switch' }, { state: 'help-button', selector: '[data-state="help-button"] .helpbtn' }, { state: 'close-x', selector: '[data-state="close-x"] .pclose' },
      { state: 'range-number', selector: '[data-state="range-number"] input[type="range"]' }, { state: 'range-number', selector: '[data-state="range-number"] output', text: '7' },
      { state: 'swatches', selector: '[data-state="swatches"] .sw .chip' }, { state: 'swatches', selector: '[data-state="swatches"] .balls .chip' },
      { state: 'long-label', selector: '[data-state="long-label"] .btn', text: 'Einstellungen' },
      { state: 'select', selector: '[data-state="select"] select' }, { state: 'select-focus', selector: '[data-state="select-focus"] select.focus' },
      { state: 'select-long', selector: '[data-state="select-long"] select' }, { state: 'select-320', selector: '[data-state="select-320"] select' },
      ...['.btn.focus:not(.primary)', '.btn.primary.focus', '.chip.focus:not(.on)', '.chip.on.focus', 'input[type="text"].focus', '.helpbtn.focus', '.pclose.focus'].map(sel => ({ state: 'focus', selector: `[data-state="focus"] ${sel}` })),
    ],
    async mount({ card }) {
      const [{ chips }, { toggleSwitch }, { tabRow }, { mountRangeNumber }] = await Promise.all([
        import('../../../src/ui/components/chips'), import('../../../src/ui/components/toggle-switch'), import('../../../src/ui/components/tab-row'), import('../../../src/ui/components/range-number'),
      ]);
      const root = specimen(card, 'Compact controls');
      const cell = (state: string, build: (host: HTMLElement) => void): void => {
        const wrap = document.createElement('div'); wrap.dataset.state = state;
        const label = document.createElement('div'); label.textContent = state; Object.assign(label.style, { font: '600 12px Fredoka, system-ui, sans-serif', color: '#1d2340', margin: '10px 0 4px' });
        const host = document.createElement('div'); host.className = 'row';
        wrap.append(label, host); root.append(wrap); build(host);
      };
      const markup = (host: HTMLElement, html: string): void => { host.innerHTML = html; };
      cell('buttons', host => markup(host, '<button class="btn" type="button">Button</button><button class="btn primary" type="button">Primary</button><button class="btn danger" type="button">Danger</button><button class="btn danger-fill" type="button">Confirm</button><button class="btn" type="button" disabled>Disabled</button>'));
      cell('focus', host => {
        markup(host, '<button class="btn focus" type="button">Button</button><button class="btn primary focus" type="button">Primary</button><input class="focus" type="text" aria-label="Name" value="Wobbler" size="10"><button class="helpbtn focus" type="button" aria-label="Hilfe">?</button><button class="pclose focus" type="button" aria-label="Schließen" style="position:static">Schließen</button>');
        const group = document.createElement('div'); group.className = 'chips'; host.append(group);
        chips(group, [{ value: 1, label: 'Eins' }, { value: 2, label: 'Zwei' }], 2, () => {});
        for (const chip of group.querySelectorAll('.chip')) chip.classList.add('focus');
      });
      cell('chips', host => { const group = document.createElement('div'); group.className = 'chips'; host.append(group); chips(group, [{ value: 1, label: 'Eins' }, { value: 2, label: 'Zwei' }, { value: 3, label: 'Drei' }], 2, () => {}); });
      cell('tabs', host => { const row = document.createElement('div'); host.append(row); tabRow(row, [{ id: 'a', label: 'Profil' }, { id: 'b', label: 'Konto' }], 'a', () => {}); });
      cell('switch', host => { for (const on of [true, false]) { const slot = document.createElement('span'); host.append(slot); toggleSwitch(slot, on, () => {}); } });
      cell('help-button', host => markup(host, '<button class="helpbtn" type="button" aria-label="Hilfe">?</button>'));
      cell('close-x', host => markup(host, '<button class="pclose" type="button" aria-label="Schließen" style="position:static">Schließen</button>'));
      cell('range-number', host => { host.classList.add('range-number'); const control = mountRangeNumber(host, { sliderId: 'compact-range', labelId: 'compact-range-label', min: 0, max: 10, onInput: () => {} }); control.render(7, 'Lautstärke'); });
      cell('swatches', host => markup(host, '<div class="chips sw"><button class="chip" type="button" aria-label="Farbe" style="background:#e5483a"></button><button class="chip on" type="button" aria-label="Farbe 2" style="background:#1d6fe0"></button></div><div class="chips balls"><button class="chip" type="button" aria-label="Ball"></button></div>'));
      cell('long-label', host => markup(host, '<button class="btn" type="button">Einstellungen zurücksetzen und neu laden</button>'));
      // Select: the arrow is drawn by controls.css, so the box is the same in every browser. Focus uses the real :focus-visible ring.
      const select = (host: HTMLElement, labels: string[], selected = 0, width = ''): HTMLSelectElement => {
        const el = document.createElement('select'); el.setAttribute('aria-label', 'Auswahl');
        if (width) el.style.width = width;
        labels.forEach((text, i) => { const o = document.createElement('option'); o.textContent = text; o.selected = i === selected; el.append(o); });
        host.append(el); return el;
      };
      cell('select', host => { select(host, ['Deutschland', 'Österreich']); });
      cell('select-focus', host => { const el = select(host, ['Deutschland', 'Österreich']); el.classList.add('focus'); queueMicrotask(() => el.focus({ focusVisible: true } as FocusOptions)); });
      cell('select-long', host => { select(host, ['Vereinigtes Königreich Großbritannien und Nordirland', 'Deutschland'], 0, '100%'); });
      cell('select-320', host => { const box = document.createElement('div'); box.style.width = '320px'; host.append(box); select(box, ['Demokratische Republik Kongo', 'Deutschland'], 0, '100%'); });
    },
  },
  {
    ...decl('tab-row'), group: 'Controls', presentation: 'atom', owners: ['m-quests-screen', 'm-replays'], cellHeight: 120,
    title: 'Tab row · first / second active / focus / English / three tabs',
    description: 'Real tabRow() segment pills from the production factory and controls.css. Clicking or using the arrow keys switches the selection through the production handlers.',
    sources: [{ file: 'src/ui/components/tab-row.ts', symbol: 'tabRow', selector: '.tabrow [role="tab"]' }],

    capabilities: 'Native button keyboard and pointer; role="tablist"/"tab", roving tabindex, arrow keys, Home and End.',
    expectations: [
      { state: 'first-active', selector: '[data-state="first-active"] .tabrow [role="tab"][aria-selected="true"]', role: 'tab', text: 'Profil' },
      { state: 'second-active', selector: '[data-state="second-active"] .tabrow [role="tab"][aria-selected="true"]', text: 'Konto' },
      { state: 'focus-inactive', selector: '[data-state="focus-inactive"] [role="tab"][aria-selected="false"].focus' },
      { state: 'focus-active', selector: '[data-state="focus-active"] [role="tab"][aria-selected="true"].focus' },
      { state: 'locale-en', selector: '[data-state="locale-en"] [role="tab"][aria-selected="true"]', text: 'Stats' },
      { state: 'three-tabs', selector: '[data-state="three-tabs"] .tabrow', absent: '[data-state="three-tabs"] .tabrow [role="tab"]:nth-child(4)' },
      { state: 'counts', selector: '[data-state="counts"] .tab-count', text: '2' }, { state: 'counts', selector: '[data-state="counts"] .tab-count.tab-gold', text: '16' },
      { state: 'five-icons', selector: '[data-state="five-icons"] .tabrow-icons .tab-ico svg' },
    ],
    async mount({ card, emit }) {
      const { tabRow } = await import('../../../src/ui/components/tab-row');
      const root = specimen(card, 'tabRow()');
      const grid = document.createElement('div'); Object.assign(grid.style, { display: 'flex', flexWrap: 'wrap', gap: '24px 32px', padding: '12px' });
      root.append(grid);
      const add = (state: string, labels: string[], active: number, focusIndex = -1, extra: { count?: number; gold?: boolean; icon?: string }[] = []): void => {
        const cell = document.createElement('div'); cell.dataset.state = state;
        Object.assign(cell.style, { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '8px', width: '296px' });
        const label = document.createElement('span'); label.textContent = state; Object.assign(label.style, { font: '600 12px Fredoka, system-ui, sans-serif', color: '#1d2340' });
        const host = document.createElement('div');
        const tabs = labels.map((text, i) => ({ id: String(i), label: text, ...extra[i] }));
        const draw = (id: string): void => tabRow(host, tabs, id, next => { emit({ name: 'tab.select', value: next }); draw(next); });
        draw(String(active));
        if (focusIndex >= 0) host.children[focusIndex].classList.add('focus');
        cell.append(host, label); grid.append(cell);
      };
      add('first-active', ['Profil', 'Konto'], 0); add('second-active', ['Profil', 'Konto'], 1);
      add('focus-inactive', ['Profil', 'Konto'], 0, 1); add('focus-active', ['Profil', 'Konto'], 0, 0);
      add('locale-en', ['Stats', 'Badges'], 0); add('three-tabs', ['Profil', 'Konto', 'Geräte'], 1);
      add('counts', ['Freunde', 'Anfragen', 'Erfolge'], 0, -1, [{}, { count: 2 }, { count: 16, gold: true }]);
      const icon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="8"/></svg>';
      add('five-icons', ['Allgemein', 'Eingabe', 'Anzeige', 'Ton', 'Hinweise'], 0, -1, Array.from({ length: 5 }, () => ({ icon })));
    },
  },
  {
    ...decl('chip-row'), group: 'Controls', presentation: 'atom', owners: ['m-inventory'], cellHeight: 120,
    title: 'Chip row · icons / second active / scrolling / keyboard / 320px',
    description: 'Real chipRowHtml() and bindChipRow() with the production .chip and .chip-row CSS: a one-line tablist of icon chips that scrolls sideways. The wardrobe uses it for showcase and category tabs. Click or use the arrow keys, Home and End.',
    sources: [{ file: 'src/ui/components/chip-row.ts', symbol: 'chipRowHtml / bindChipRow', selector: '.chip-row .chip' }],

    capabilities: 'Native button keyboard and pointer; role="tablist"/"tab", roving tabindex, arrow keys with wrap, Home and End. The edge fade comes from the menu scroll-fade, which an atom frame does not install.',
    expectations: [
      { state: 'first-active', selector: '[data-state="first-active"] .chip-row .chip.on[aria-selected="true"][data-chip="a"]', role: 'tab' },
      { state: 'second-active', selector: '[data-state="second-active"] .chip-row .chip.on[data-chip="b"]' },
      { state: 'scrolling', selector: '[data-state="scrolling"] .chip-row .chip:nth-child(9)' },
      { state: 'keyboard', selector: '[data-state="keyboard"] .chip-row .chip.on[data-chip="b"]', focused: true, act: () => {
        const first = document.querySelector<HTMLElement>('[data-state="keyboard"] .chip.on')!;
        first.focus(); first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      } },
      { state: 'narrow-320', selector: '[data-state="narrow-320"] .chip-row .chip.on[data-chip="a"]' },
    ],
    async mount({ card, emit }) {
      const { bindChipRow, chipRowHtml } = await import('../../../src/ui/components/chip-row');
      const root = specimen(card, 'chipRowHtml() + bindChipRow()');
      const grid = document.createElement('div'); Object.assign(grid.style, { display: 'flex', flexDirection: 'column', gap: '20px', padding: '12px' });
      root.append(grid);
      const ICONS = ['achievement:star', 'cosmetic:palette', 'achievement:ball', 'cosmetic:hair', 'cosmetic:cap', 'cosmetic:eyes', 'cosmetic:glasses', 'cosmetic:mouth', 'cosmetic:lei', 'cosmetic:body'] as const, NAMES = ['Empfohlen', 'Farbe', 'Bälle', 'Haar', 'Kopf', 'Augen', 'Brille', 'Mund', 'Hals', 'Körper'];
      const add = (state: string, count: number, active: number, width?: string): void => {
        const cell = document.createElement('div'); cell.dataset.state = state; if (width) cell.style.width = width;
        const label = document.createElement('span'); label.textContent = state; Object.assign(label.style, { font: '600 12px Fredoka, system-ui, sans-serif', color: '#1d2340' });
        const row = document.createElement('div'); row.className = 'chip-row';
        const chips = Array.from({ length: count }, (_, i) => ({ id: String.fromCharCode(97 + i), label: NAMES[i]!, icon: ICONS[i]! }));
        const draw = (id: string): void => { row.innerHTML = chipRowHtml(chips, id, undefined, `chip-${state}`); };
        bindChipRow(row, id => { emit({ name: 'chip.select', value: id }); draw(id); });
        draw(String.fromCharCode(97 + active));
        cell.append(row, label); grid.append(cell);
      };
      add('first-active', 3, 0); add('second-active', 3, 1); add('scrolling', 10, 0, '360px'); add('keyboard', 3, 0); add('narrow-320', 10, 0, '320px');
    },
  },
  ...(['help-tip', 'help-tip-upward'] as const).map((id): LibraryCase => ({
    ...decl(id), group: 'Controls', presentation: 'atom', cellHeight: id === 'help-tip-upward' ? 300 : undefined, title: id === 'help-tip' ? 'Help tip · closed / hover / sticky / Escape' : 'Help tip · upward',
    description: 'Real mountHelpTip() in the production .row.tipped context. Use pointer hover, button click or Enter, outside click and Escape. Upward placement follows actual viewport geometry.',
    sources: [{ file: 'src/ui/components/help-tip.ts', symbol: 'mountHelpTip', selector: '.helpbtn / .helppanel' }],
    owners: ['m-settings'],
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

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = controls;
