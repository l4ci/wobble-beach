import type { LibraryCase, StateExpectation } from '../types';
import { COMPLETE_LANGS, LANGUAGES, languageLabel } from '../../../src/i18n/registry';
import { t } from '../../../src/i18n';

/** One state per tab after General (the default state): the tab, and a control only that tab holds. */
const TAB_STATES = [['tab-input', 'input', '#c-devs'], ['tab-display', 'display', '#c-fx'], ['tab-sound', 'sound', '.volume-row']] as const;

export const menu: LibraryCase[] = (['default', 'tilt-permission', 'paused-participants', 'admin', 'eight-languages', 'unpublished-locale', 'purist'] as const).map(variant => ({
  id: `settings-${variant}`, title: `Settings · ${variant}`, group: 'Screens',
  description: (variant === 'eight-languages' ? 'Eight registered language names in the real Settings dropdown; this is now the real public set; the fixture selection stays in the frame and does not switch the page language. ' : variant === 'unpublished-locale' ? 'Review any complete catalogue: select a language in the catalog toolbar and compare desktop and phone sizes. The Settings dropdown uses fixture-only options. ' : '') + 'Production view + fixture ports. Real Settings template, handlers and router; changes stay in this frame. Inspect the existing title, row labels, action button, inputs, keyboard icons and settings cog in their owning composition.',
  sources: [
    { file: 'src/ui/screens/settings.ts', symbol: 'mountSettings / SETTINGS_DEF', selector: '.ptitle / .rl / .actions / #c-devs' },
    { file: 'src/ui/components/tilt-sensitivity.ts', symbol: 'mountTiltSensitivity', selector: '#settings-tilt' },
    { file: 'src/ui/components/range-number.ts', symbol: 'mountRangeNumber', selector: '.volume-row / #settings-tilt' },
    { file: 'src/ui/components/app-controls.ts', symbol: 'mountAppControls', selector: '#settings-button' },
  ],
  owners: ['m-settings'], states: variant === 'default' ? [variant, ...TAB_STATES.map(([state]) => state), 'purist-help'] : [variant],
  expectations: variant === 'default' ? [
    { state: variant, selector: '#m-settings #settings-tab-general[aria-selected=true]', role: 'tab' },
    { state: variant, selector: '#m-settings #s-general:not([hidden]) #c-purist button', absent: '#s-input:not([hidden])' },
    { state: variant, selector: '#m-settings #s-general #settings-version:not(:empty)' }, { state: variant, selector: '#m-settings #s-general #r-admin[hidden]' },
    ...TAB_STATES.map(([state, tab]): StateExpectation => ({ state, selector: `#m-settings #settings-tab-${tab}[aria-selected=true]`, role: 'tab', act: () => (document.getElementById(`settings-tab-${tab}`) as HTMLButtonElement).click() })),
    ...TAB_STATES.map(([state, tab, probe]): StateExpectation => ({ state, selector: `#m-settings #s-${tab}:not([hidden]) ${probe}`, absent: '#s-general:not([hidden])' })),
    // The Purist help floats over the card (#1234): open on the General tab, not clipped by the scrolling card.
    { state: 'purist-help', selector: '#m-settings #h-purist .helppanel:not([hidden])', role: 'tooltip', act: () => {
      (document.getElementById('settings-tab-general') as HTMLButtonElement).click();
      if (document.querySelector('#h-purist .helpbtn[aria-expanded=false]')) (document.querySelector('#h-purist .helpbtn') as HTMLButtonElement).click();
    } },
  ] : variant === 'unpublished-locale' ? [{ state: variant, selector: '#s-general:not([hidden]) #l-lang', text: () => t('screens.settings.language') }]
    : variant === 'eight-languages' ? [{ state: variant, selector: '#c-lang [role=combobox]' }]
    : variant === 'purist' ? [{ state: variant, selector: '#m-settings #s-display:not([hidden]) #c-fx button.chip:disabled:not(.on)', text: () => t('screens.settings.fx.gimmicks') }] : [variant === 'admin' ? { state: variant, selector: '#s-general:not([hidden]) #r-admin:not([hidden]) #settings-admin' }
    : variant === 'tilt-permission' ? { state: variant, selector: '#s-input:not([hidden]) #settings-tilt-calibrate:disabled' }
    : { state: variant, selector: '#s-input:not([hidden]) #settings-player-inputs' }],
  capabilities: variant === 'tilt-permission'
    ? 'Fixture: coarse pointer + tilt available, permission not ready. Hardware sensors are not exercised.'
    : 'Fixture: fine pointer, no coarse pointer/tilt/gamepads; paused case edits two active human slots.',
  async mount(fixture) {
    const [{ mountSettings }, { mountAppControls }, { settingsFixture }, { configureChips }] = await Promise.all([
      import('../../../src/ui/screens/settings'), import('../../../src/ui/components/app-controls'), import('../fixtures'), import('../../../src/ui/components/chips'),
    ]);
    const model = settingsFixture(fixture, variant === 'eight-languages' || variant === 'unpublished-locale' || variant === 'purist' ? 'default' : variant);
    if (variant === 'purist') model.ctx.session.purist = true;   // Purist: the gimmick chip shows off and disabled
    // The settings read the page-level version label (index.html); the library page carries one too.
    if (variant === 'paused-participants') {
      const { mountPause } = await import('../../../src/ui/screens/pause');
      const pause = mountPause(document.getElementById('menu')!, model.ctx);
      model.ctx.router.register(pause.def, pause.el); pause.render();
    }
    let selectedLanguage = fixture.locale as string;
    const languageChoices = variant === 'eight-languages' || variant === 'unpublished-locale' ? {
      options: LANGUAGES.filter(({ code }) => variant === 'eight-languages' || COMPLETE_LANGS.some(complete => complete === code)).map(entry => ({ value: entry.code, label: languageLabel(entry) })),
      value: () => selectedLanguage,
      select: async (code: string) => { selectedLanguage = code; fixture.emit({ name: 'settings.language.fixture', value: code }); return false; },
    } : undefined;
    const settings = mountSettings(fixture.card, { ...model.ctx, languageChoices });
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
