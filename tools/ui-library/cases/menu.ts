import type { LibraryCase } from '../types';

export const menu: LibraryCase[] = (['default', 'tilt-permission', 'paused-participants', 'admin'] as const).map(variant => ({
  id: `settings-${variant}`, title: `Settings · ${variant}`, group: 'Screens',
  description: 'Production view + fixture ports. Real Settings template, handlers and router; changes stay in this frame. Inspect the existing title, row labels, action button, inputs, keyboard icons and settings cog in their owning composition.',
  sources: [
    { file: 'src/ui/screens/settings.ts', symbol: 'mountSettings / SETTINGS_DEF', selector: '.ptitle / .rl / .actions / #c-devs' },
    { file: 'src/ui/components/tilt-sensitivity.ts', symbol: 'mountTiltSensitivity', selector: '#settings-tilt' },
    { file: 'src/ui/components/range-number.ts', symbol: 'mountRangeNumber', selector: '.volume-row / #settings-tilt' },
    { file: 'src/ui/components/app-controls.ts', symbol: 'mountAppControls', selector: '#settings-button' },
  ],
  owners: ['m-settings'], states: [variant],
  expectations: variant === 'default' ? [{ state: variant, selector: '#m-settings #c-purist button' }, { state: variant, selector: '#m-settings #settings-version:not(:empty)' }, { state: variant, selector: '#r-admin[hidden]' }]
    : variant === 'tilt-permission' ? [{ state: variant, selector: '#settings-tilt-calibrate:disabled' }]
    : variant === 'admin' ? [{ state: variant, selector: '#r-admin:not([hidden]) #settings-admin' }]
    : [{ state: variant, selector: '#settings-player-inputs' }],
  capabilities: variant === 'tilt-permission'
    ? 'Fixture: coarse pointer + tilt available, permission not ready. Hardware sensors are not exercised.'
    : 'Fixture: fine pointer, no coarse pointer/tilt/gamepads; paused case edits two active human slots.',
  async mount(fixture) {
    const [{ mountSettings }, { mountAppControls }, { settingsFixture }, { configureChips }] = await Promise.all([
      import('../../../src/ui/screens/settings'), import('../../../src/ui/components/app-controls'), import('../fixtures'), import('../../../src/ui/components/chips'),
    ]);
    const model = settingsFixture(fixture, variant);
    // The settings read the page-level version label (index.html); the library page carries one too.
    if (variant === 'paused-participants') {
      const { mountPause } = await import('../../../src/ui/screens/pause');
      const pause = mountPause(document.getElementById('menu')!, model.ctx);
      model.ctx.router.register(pause.def, pause.el); pause.render();
    }
    const settings = mountSettings(fixture.card, model.ctx);
    model.ctx.router.register(settings.def, settings.el);
    model.rerender(settings.render);
    configureChips({ afterPick: () => { model.ctx.actions.saveSettings(); settings.render(); } });
    const toolbar = mountAppControls(document.body, model.ctx);
    toolbar.update({ visible: true });
    settings.show(variant === 'paused-participants'
      ? { kind: 'pause', profileIdentity: null, mode: '2p', matchIdentity: 1, runner: null, roomCode: '' }
      : { kind: 'screen', screen: 'm-step1', profileIdentity: null });
  },
}));
