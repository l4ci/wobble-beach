import { decl } from './menu.decl';
export { order } from './menu.decl';
import type { LibraryCase, StateExpectation } from '../types';
import { COMPLETE_LANGS, LANGUAGES } from '../../../src/i18n/registry';
import { languageChoiceLabel, t } from '../../../src/i18n';
import type { TextKey } from '../../../src/i18n';
import { keyLabel } from '../../../src/config/binding-labels';
import type { BindSet } from '../../../src/config/bindings';
import { specimen } from '../scaffold';

/** One state per tab after General (the default state): the tab, and a control only that tab holds. */
const TAB_STATES = [['tab-input', 'input', '#c-devs'], ['tab-display', 'display', '#c-fx'], ['tab-sound', 'sound', '.volume-row']] as const;

const settingsVariants: LibraryCase[] = (['default', 'tilt-permission', 'paused-participants', 'admin', 'eight-languages', 'locale-review', 'purist'] as const).map(variant => ({
  ...decl(`settings-${variant}`), title: `Settings · ${variant}`, group: 'Screens',
  description: (variant === 'eight-languages' ? 'Eight registered language names in the real Settings dropdown; this is now the real public set; the fixture selection stays in the frame and does not switch the page language. ' : variant === 'locale-review' ? 'Review any complete catalogue: select a language in the catalog toolbar and compare desktop and phone sizes. The Settings dropdown uses fixture-only options. ' : '') + 'Production view + fixture ports. Real Settings template, handlers and router; changes stay in this frame. Inspect the existing title, row labels, action button, inputs, keyboard icons and settings cog in their owning composition.',
  sources: [
    { file: 'src/ui/screens/settings.ts', symbol: 'mountSettings / SETTINGS_DEF', selector: '.ptitle / .rl / .actions / #c-devs' },
    { file: 'src/ui/components/tilt-sensitivity.ts', symbol: 'mountTiltSensitivity', selector: '#settings-tilt' },
    { file: 'src/ui/components/range-number.ts', symbol: 'mountRangeNumber', selector: '.volume-row / #settings-tilt' },
    { file: 'src/ui/components/app-controls.ts', symbol: 'mountAppControls', selector: '#settings-button' },
    { file: 'src/ui/legal/links.ts', symbol: 'renderLegalLinks', selector: '#settings-legal' },
    { file: 'src/ui/screens/settings-bindings.ts', symbol: 'mountSettingsBindings', selector: '#settings-bindings' },
  ],
  owners: ['m-settings'],
  expectations: variant === 'default' ? [
    { state: variant, selector: '#m-settings #settings-tab-general[aria-selected=true]', role: 'tab' },
    { state: variant, selector: '#m-settings #s-general:not([hidden]) #c-purist button', absent: '#s-input:not([hidden])' },
    { state: variant, selector: '#m-settings #s-general #settings-version:not(:empty)' }, { state: variant, selector: '#m-settings #s-general #r-admin[hidden]' },
    { state: variant, selector: '#m-settings #s-general #settings-legal a[target="_blank"]', role: 'link' }, // imprint and privacy (#1378)
    ...TAB_STATES.map(([state, tab]): StateExpectation => ({ state, selector: `#m-settings #settings-tab-${tab}[aria-selected=true]`, role: 'tab', act: () => (document.getElementById(`settings-tab-${tab}`) as HTMLButtonElement).click() })),
    ...TAB_STATES.map(([state, tab, probe]): StateExpectation => ({ state, selector: `#m-settings #s-${tab}:not([hidden]) ${probe}`, absent: '#s-general:not([hidden])' })),
    // Music (#2315) and menu sound (#2299) volumes follow the effects volume: the same control, range and saving.
    { state: 'tab-sound', selector: '#s-sound:not([hidden]) #settings-volume-row + #settings-music-volume-row + #settings-ui-volume-row' },
    { state: 'tab-sound', selector: '#s-sound #l-music-volume', text: () => t('screens.settings.musicVolume') },
    { state: 'tab-sound', selector: '#s-sound #l-ui-volume', text: () => t('screens.settings.uiVolume') },
    { state: 'tab-sound', selector: '#s-sound #settings-music-volume[type=range][min="0"][max="10"]' },
    { state: 'tab-sound', selector: '#s-sound #settings-ui-volume[type=range][min="0"][max="10"]' },
    { state: 'tab-display', selector: '#s-display #l-graphics', text: () => t('screens.settings.graphics') },
    { state: 'tab-display', selector: '#s-display #c-fx button.chip:nth-child(5):last-child' },
    { state: 'tab-display', selector: '#s-display #c-gimmicks button[role=switch]', role: 'switch' },
    { state: 'tab-display', selector: '#s-display #c-fps button[role=switch]', role: 'switch' },
    // The Purist help floats over the card (#1234): open on the General tab, not clipped by the scrolling card.
    { state: 'purist-help', selector: '#m-settings #h-purist .helppanel:not([hidden])', role: 'tooltip', act: () => {
      (document.getElementById('settings-tab-general') as HTMLButtonElement).click();
      if (document.querySelector('#h-purist .helpbtn[aria-expanded=false]')) (document.querySelector('#h-purist .helpbtn') as HTMLButtonElement).click();
    } },
    // The binding editor (#838) closes the Input tab, after the touch rows; a row waits for a key in the real owner.
    { state: 'tab-input-bindings', selector: '#m-settings #s-input:not([hidden]) #r-tj ~ #r-ta ~ #settings-bindings.bind-editor:last-child .bind-row[data-focus-id="row:jump"].capturing', role: 'button',
      // The whole editor stays in the state frame: set tabs, rows, the status panel and Reset.
      also: '#m-settings #settings-bindings *', act: () => {
      (document.getElementById('settings-tab-input') as HTMLButtonElement).click();
      (document.querySelector('#settings-bindings .bind-row[data-focus-id="row:jump"]') as HTMLButtonElement).click();
    } },
    { state: 'tab-input-bindings', selector: '#m-settings #settings-bindings [role=status]', text: () => t('screens.settings.bindings.capture.key') },
    { state: 'tab-input-bindings', selector: '#m-settings #settings-bindings [role=status] [data-focus-id="cancel"]', role: 'button' },
  ] : variant === 'locale-review' ? [{ state: variant, selector: '#s-general:not([hidden]) #l-lang', text: () => t('screens.settings.language') }]
    : variant === 'eight-languages' ? [{ state: variant, selector: '#c-lang [role=combobox]' }]
    : variant === 'purist' ? [{ state: variant, selector: '#m-settings #s-display:not([hidden]) #c-gimmicks button[role=switch]:disabled[aria-checked=false]', role: 'switch' }, { state: variant, selector: '#l-gimmicks', text: () => t('screens.settings.fx.gimmicks') }] : [variant === 'admin' ? { state: variant, selector: '#s-general:not([hidden]) #r-admin:not([hidden]) #settings-admin' }
    : variant === 'tilt-permission' ? { state: variant, selector: '#s-input:not([hidden]) #settings-tilt-calibrate:disabled' }
    : { state: variant, selector: '#s-input:not([hidden]) #settings-player-inputs' },
  // Tilt plays on the touch button: its hint shows the button's drawing, named like the button (#1107).
  ...(variant === 'tilt-permission' ? [{ state: variant, selector: '#s-input:not([hidden]) #c-react-hint .inline-icon[data-icon="achievement:bubble"] > svg[aria-label]', role: 'img' }] : [])],
  capabilities: variant === 'tilt-permission'
    ? 'Fixture: coarse pointer + tilt available, permission not ready. Hardware sensors are not exercised.'
    : 'Fixture: fine pointer, no coarse pointer/tilt/gamepads; paused case edits two active human slots. Bindings: real key capture in the frame (Escape cancels), the save always succeeds, no pad (the gamepad set is locked).',
  async mount(fixture) {
    const [{ mountSettings }, { mountAppControls }, { settingsFixture, settingsBindings }, { configureChips }] = await Promise.all([
      import('../../../src/ui/screens/settings'), import('../../../src/ui/components/app-controls'), import('../fixtures'), import('../../../src/ui/components/chips'),
    ]);
    const model = settingsFixture(fixture, variant === 'eight-languages' || variant === 'locale-review' || variant === 'purist' ? 'default' : variant);
    if (variant === 'purist') model.ctx.session.purist = true;   // Purist: the Gimmicks switch shows off and disabled
    // The settings read the page-level version label (index.html); the library page carries one too.
    if (variant === 'paused-participants') {
      const { mountPause } = await import('../../../src/ui/screens/pause');
      const pause = mountPause(document.getElementById('menu')!, model.ctx);
      model.ctx.router.register(pause.def, pause.el); pause.render();
    }
    let selectedLanguage = fixture.locale as string;
    const languageChoices = variant === 'eight-languages' || variant === 'locale-review' ? {
      options: LANGUAGES.filter(({ code }) => variant === 'eight-languages' || COMPLETE_LANGS.some(complete => complete === code)).map(entry => ({ value: entry.code, label: languageChoiceLabel(entry) })),
      value: () => selectedLanguage,
      select: async (code: string) => { selectedLanguage = code; fixture.emit({ name: 'settings.language.fixture', value: code }); return false; },
    } : undefined;
    const settings = mountSettings(fixture.card, { ...model.ctx, languageChoices }, undefined, settingsBindings);
    model.ctx.router.register(settings.def, settings.el);
    model.rerender(settings.render);
    configureChips({ afterPick: () => { model.ctx.actions.saveSettings(); settings.render(); } });
    const toolbar = mountAppControls(document.body, model.ctx);
    toolbar.update({ visible: true });
    settings.show(variant === 'paused-participants'
      ? { kind: 'pause', profileIdentity: null, mode: '2p', matchIdentity: 1, runner: null, roomCode: '' }
      : { kind: 'screen', screen: 'm-step1', profileIdentity: null });
    if (variant === 'purist') (document.getElementById('settings-tab-display') as HTMLButtonElement).click();   // the fx chips live on the Display tab
    if (variant === 'tilt-permission') (document.getElementById('settings-tab-input') as HTMLButtonElement).click();   // the permission note lives on the Input tab
  },
}));

const BIND = 'screens.settings.bindings.';
const bindText = (key: string) => (): string => t(`${BIND}${key}` as TextKey);
/** Each library state of the binding editor: one line says what it shows. */
const BINDING_STATES = [
  ['default', 'the WASD set, Space as second jump, the note and the reset button'],
  ['arrows', 'the arrow set; the second jump shows "Not assigned"'],
  ['pad-connected', 'a connected standard pad; the stick note'],
  ['pad-disconnected', 'no pad: saved buttons stay visible, capture is unavailable, the text says connect and press'],
  ['pad-nonstandard', 'a pad without the standard layout: capture is unavailable, the fixed buttons are explained'],
  ['capture-key', 'waiting for a key, with a visible Cancel'],
  ['capture-pad', 'waiting for a pad button, with a visible Cancel'],
  ['conflict', 'the key belongs to another action: owner listed, Swap with a preview of the result, Cancel'],
  ['conflict-multi', 'several owners and no valid swap: owners listed, "choose another key"'],
  ['reserved', 'a reserved key: the panel says why it cannot be bound'],
  ['reset-confirm', 'reset all asks for confirmation'],
  ['not-saved', 'saving failed: "Not saved" and Retry'],
  ['keyboard-focus', 'keyboard focus ring on a row'],
  ['pad-focus', 'pad focus ring on a gamepad-set row (a pad drives the same ring as the keyboard)'],
] as const;

const settingsInputBindings: LibraryCase = {
  ...decl('settings-input-bindings'), group: 'Controls', presentation: 'atom', owners: ['m-settings'], cellHeight: 420,
  title: 'Settings · input bindings · every state',
  description: 'The production owner mountSettingsBindings() with the real mountBindingEditor() and controls.css, one frame per state; the game shows it in Settings → Input (case settings-default, state tab-input-bindings). Each frame reaches its state through the real editor (set tab, row, key press, Reset); the fixture supplies only the session table, the pad state and a save that can fail. States: '
    + BINDING_STATES.map(([state, note]) => `${state} (${note})`).join('; ') + '.',
  sources: [
    { file: 'src/ui/screens/settings-bindings.ts', symbol: 'mountSettingsBindings', selector: '.bind-editor' },
    { file: 'src/ui/components/binding-editor.ts', symbol: 'mountBindingEditor', selector: '.bind-editor' },
    { file: 'src/ui/components/tab-row.ts', symbol: 'tabRow', selector: '.bind-editor .tabrow' },
    { file: 'src/config/binding-labels.ts', symbol: 'keyLabel / buttonLabel', selector: '.keycap' },
  ],

  capabilities: 'Native button keyboard and pointer. Real key capture, scoped to each state cell: a capturing row takes only keys pressed inside its cell (Escape cancels). A cell never gets `blur`, so a lost window focus neither cancels the capture nor forgets swallowed key releases. Fixture ports: one session table per cell, a fixed pad state, pad capture never reports a button, the not-saved cell fails its first save. The full Settings screen captures on the window in settings-default.',
  expectations: [
    ...BINDING_STATES.map(([state]): StateExpectation => ({
      // `also` keeps every part of the editor in the isolated state frame, whichever inner element another expectation reads.
      state, selector: `[data-state="${state}"] .bind-editor`, also: `[data-state="${state}"] .bind-editor *`, absent: `[data-state="${state}"] .bind-editor:empty`,
    })),
    { state: 'default', selector: '[data-state="default"] .bind-row[data-focus-id="row:jump2"] .keycap', text: () => keyLabel('Space') },
    { state: 'default', selector: '[data-state="default"] .bind-note', text: bindText('note') },
    { state: 'default', selector: '[data-state="default"] [data-focus-id="reset"]', role: 'button', text: bindText('reset') },
    { state: 'arrows', selector: '[data-state="arrows"] .bind-row[data-focus-id="row:jump2"] .keycap.empty', text: bindText('unassigned') },
    { state: 'pad-connected', selector: '[data-state="pad-connected"] .bind-row[data-focus-id="row:jump"] .keycap', text: 'A', absent: '[data-state="pad-connected"] .bind-row:disabled' },
    { state: 'pad-disconnected', selector: '[data-state="pad-disconnected"] .bind-row:disabled[data-focus-id="row:jump"] .keycap', text: 'A' },
    { state: 'pad-disconnected', selector: '[data-state="pad-disconnected"] .bind-note', text: bindText('pad.disconnected') },
    { state: 'pad-nonstandard', selector: '[data-state="pad-nonstandard"] .bind-note', text: bindText('pad.nonstandard'), absent: '[data-state="pad-nonstandard"] .bind-row:not(:disabled)' },
    { state: 'capture-key', selector: '[data-state="capture-key"] [role=status]', text: bindText('capture.key') },
    { state: 'capture-key', selector: '[data-state="capture-key"] [data-focus-id="cancel"]', role: 'button' },
    { state: 'capture-pad', selector: '[data-state="capture-pad"] [role=status]', text: bindText('capture.pad') },
    { state: 'capture-pad', selector: '[data-state="capture-pad"] [data-focus-id="cancel"]', role: 'button' },
    { state: 'conflict', selector: '[data-state="conflict"] [role=status] .bind-list li', text: () => `${t(`${BIND}set.wasd` as TextKey)} · ${t(`${BIND}action.right` as TextKey)}` },
    { state: 'conflict', selector: '[data-state="conflict"] [data-focus-id="swap"]', role: 'button', text: bindText('swap') },
    { state: 'conflict', selector: '[data-state="conflict"] [data-focus-id="cancel"]', role: 'button' },
    { state: 'conflict-multi', selector: '[data-state="conflict-multi"] [role=status] .bind-warn', text: () => t(`${BIND}conflict.multi.key` as TextKey, { key: 'W' }), absent: '[data-state="conflict-multi"] [data-focus-id="swap"]' },
    { state: 'conflict-multi', selector: '[data-state="conflict-multi"] [role=status] .bind-list li:nth-child(2)' },
    { state: 'reserved', selector: '[data-state="reserved"] [role=status] .bind-warn', text: () => t(`${BIND}reserved.key` as TextKey, { key: 'Tab' }) },
    { state: 'reset-confirm', selector: '[data-state="reset-confirm"] [role=status]', text: bindText('reset.confirm') },
    { state: 'reset-confirm', selector: '[data-state="reset-confirm"] [data-focus-id="reset-go"]', role: 'button', text: bindText('reset.go') },
    { state: 'not-saved', selector: '[data-state="not-saved"] [role=status] .bind-warn', text: bindText('notSaved') },
    { state: 'not-saved', selector: '[data-state="not-saved"] [data-focus-id="retry"]', role: 'button', text: bindText('retry') },
    { state: 'keyboard-focus', selector: '[data-state="keyboard-focus"] .bind-row[data-focus-id="row:jump"]', focused: true, act: () => focusRow('keyboard-focus', 'jump') },
    { state: 'pad-focus', selector: '[data-state="pad-focus"] .bind-row[data-focus-id="row:left"]', focused: true, act: () => focusRow('pad-focus', 'left') },
  ],
  async mount({ card, emit }) {
    const [{ mountSettingsBindings }, { cloneBindings, DEFAULT_BINDINGS }, { loadLang }] = await Promise.all([
      import('../../../src/ui/screens/settings-bindings'), import('../../../src/config/bindings'), import('../../../src/i18n'),
    ]);
    await Promise.all([loadLang('de'), loadLang('en')]);
    const root = specimen(card, 'mountSettingsBindings()');
    const grid = document.createElement('div'); Object.assign(grid.style, { display: 'flex', flexWrap: 'wrap', gap: '28px', padding: '12px' });
    root.append(grid);
    const click = (cell: HTMLElement, selector: string): void => cell.querySelector<HTMLButtonElement>(selector)!.click();
    const row = (action: string) => (cell: HTMLElement): void => click(cell, `[data-focus-id="row:${action}"]`);
    /** A key pressed in the cell while its row captures: the owner takes the press and swallows the release. */
    const press = (code: string) => (cell: HTMLElement): void => { for (const type of ['keydown', 'keyup'] as const) cell.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true })); };
    /**
     * The production owner per state, with fixture ports: its own session table, a pad state, a save that can fail.
     * `steps` reach the state through the real editor (set tab, row, key, Reset) like a player would. A capture listens
     * on its own cell, not the window: it takes only keys pressed in that cell, so the frame keeps its keyboard.
     */
    const add = (state: string, set: BindSet, steps: ((cell: HTMLElement) => void)[] = [], { pad = { connected: true, standard: true }, failedSaves = 0 } = {}): void => {
      const cell = document.createElement('div'); cell.dataset.state = state;
      Object.assign(cell.style, { flex: '1 1 300px', maxWidth: '520px', minWidth: '0' });
      const host = document.createElement('div'); cell.append(host); grid.append(cell);
      const session = { bindings: cloneBindings(DEFAULT_BINDINGS) };
      let fails = failedSaves;
      mountSettingsBindings(host, {
        session,
        actions: { saveBindings: async next => { session.bindings = next; emit({ name: 'binding.save' }); if (fails > 0) { fails--; return false; } return true; } },
        bindingPad: { capture: () => { emit({ name: 'binding.pad-capture' }); return () => {}; }, state: () => pad },
      }, () => true, () => emit({ name: 'binding.changed' }), cell);
      if (set !== 'wasd') click(cell, `[role=tab][data-tab="${set}"]`);
      for (const step of steps) step(cell);
    };
    add('default', 'wasd');
    add('arrows', 'arrows');
    add('pad-connected', 'pad');
    add('pad-disconnected', 'pad', [], { pad: { connected: false, standard: true } });
    add('pad-nonstandard', 'pad', [], { pad: { connected: true, standard: false } });
    add('capture-key', 'wasd', [row('jump')]);
    add('capture-pad', 'pad', [row('jump')]);
    add('conflict', 'wasd', [row('left'), press('KeyD')]);
    add('conflict-multi', 'arrows', [row('jump'), press('KeyW')]);
    add('reserved', 'wasd', [row('jump'), press('Tab')]);
    add('reset-confirm', 'wasd', [cell => click(cell, '[data-focus-id="reset"]')]);
    // The first save fails, as when storage is full; Retry saves again and succeeds.
    add('not-saved', 'wasd', [cell => click(cell, '[data-focus-id="reset"]'), cell => click(cell, '[data-focus-id="reset-go"]')], { failedSaves: 1 });
    add('keyboard-focus', 'wasd');
    add('pad-focus', 'pad');
    // The owner reports a failed save after the save promise settles.
    await new Promise(resolve => setTimeout(resolve));
  },
};
function focusRow(state: string, action: string): void {
  // A keyboard or a pad drives the menu with the focus ring (#menu.kb); a script focus alone would not show it.
  document.getElementById('menu')?.classList.add('kb');
  document.querySelector<HTMLElement>(`[data-state="${state}"] .bind-row[data-focus-id="row:${action}"]`)?.focus();
}

export const menu: LibraryCase[] = [...settingsVariants, settingsInputBindings];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = menu;
