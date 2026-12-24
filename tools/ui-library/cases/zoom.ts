import { decl } from './zoom.decl';
export { order } from './zoom.decl';
import type { FixtureContext, LibraryCase } from '../types';
import type { ViewZoomUi } from '../../../src/ui/contracts/view-zoom';
import type { ReplayViewerUi } from '../../../src/ui/contracts/replay';
import { zoomPercent } from '../../../src/ui/screens/zoom-bar';

const menuRoot = (): HTMLElement => document.getElementById('menu')!;
const NOTE = 'View fixture: the zoom port is local (stored value and window floor are fixed per state); preview and save are captured as events, no setting is written and no court is drawn.';

/** A zoom port with a fixed floor; preview and save are recorded as fixture events. */
function zoomPort(fixture: FixtureContext, stored: number, floor: number): ViewZoomUi {
  return {
    stored: () => stored, floor: () => floor,
    preview: zoom => fixture.emit({ name: 'zoom.preview', value: zoom }),
    save: zoom => { stored = zoom; fixture.emit({ name: 'zoom.save', value: zoom }); },
  };
}

/** Settings and the zoom bar with one port, as the app wires them: the entry opens the bar, Save or Cancel returns. */
async function mountSettingsWithZoom(fixture: FixtureContext, port: ViewZoomUi) {
  const [{ mountSettings }, { mountZoomBar }, { settingsFixture, settingsBindings }] = await Promise.all([
    import('../../../src/ui/screens/settings'), import('../../../src/ui/screens/zoom-bar'), import('../fixtures')]);
  const model = settingsFixture(fixture, 'default');
  const ctx = { ...model.ctx, viewZoom: port };
  const bar = mountZoomBar(menuRoot(), ctx);
  const settings = mountSettings(fixture.card, ctx, bar, settingsBindings);
  ctx.router.register(settings.def, settings.el);
  ctx.router.register(bar.def, bar.el);
  settings.show({ kind: 'screen', screen: 'm-step1', profileIdentity: null });
  document.getElementById('settings-tab-display')!.click();
  return { settings, bar, ctx };
}

const settingsZoom: LibraryCase = {
  ...decl('settings-zoom'), title: 'Settings · zoom level', group: 'Screens', owners: ['m-settings'],
  description: `Production Display tab row "Zoom level": the shown court size in percent and "Set zoom level", which closes Settings and opens the zoom bar. Disabled with a note when the window has no range (phone portrait). ${NOTE}`,
  sources: [{ file: 'src/ui/screens/settings.ts', symbol: 'mountSettings', selector: '#r-zoom' }],
  capabilities: 'Safe fixture zoom port per state: entry 100% with range, stored 60%, disabled with floor 100%.',
  obligations: ['The window floor itself (480 CSS px, 50%) is unit-tested in tests/unit/render/court-zoom.test.ts; this frame fixes it per state.'],
  expectations: [
    { state: 'entry', selector: '#settings-zoom-value', text: () => zoomPercent(1) },
    { state: 'entry', selector: '#settings-zoom:not(:disabled)', absent: '#settings-zoom-note:not([hidden])' },
    { state: 'stored', selector: '#settings-zoom-value', text: () => zoomPercent(0.6) },
    { state: 'stored', selector: '#settings-zoom:not(:disabled)' },
    { state: 'disabled', selector: '#settings-zoom:disabled' },
    { state: 'disabled', selector: '#settings-zoom-note:not([hidden])' },
  ],
  async mount(fixture) {
    const state = new URLSearchParams(location.search).get('state') ?? 'entry';
    await mountSettingsWithZoom(fixture, zoomPort(fixture, state === 'stored' ? 0.6 : 1, state === 'disabled' ? 1 : 0.5));
  },
};

const zoomBar: LibraryCase = {
  ...decl('zoom-bar'), title: 'Zoom bar · slider, Cancel and Save', group: 'Screens', owners: ['m-zoom'],
  description: `The zoom bar opened from Settings: the shared bottom control bar with a slider from the window floor up to Default (100%), the value in percent, Cancel and Save. Moving the slider previews live; only Save stores. ${NOTE}`,
  sources: [{ file: 'src/ui/screens/zoom-bar.ts', symbol: 'mountZoomBar', selector: '#m-zoom' }],
  capabilities: 'Real zoom bar factory opened through the real Settings entry; floor 50%.',
  obligations: ['The court behind the bar (frozen match, live online match or the still court from the main menu) is not part of this frame; tests/visual/zoom-bar.spec.ts checks it in the game.'],
  expectations: [
    { state: 'default', selector: '#zoom-slider', value: '1', focused: true },
    { state: 'default', selector: '#zoom-value', text: () => zoomPercent(1) },
    { state: 'default', selector: '#zoom-cancel' },
    { state: 'default', selector: '#zoom-save' },
    { state: 'lower-end', selector: '#zoom-slider', value: '0.5', act: () => {
      const slider = document.getElementById('zoom-slider') as HTMLInputElement;
      slider.value = slider.min; slider.dispatchEvent(new Event('input', { bubbles: true }));
    } },
    { state: 'lower-end', selector: '#zoom-value', text: () => zoomPercent(0.5) },
  ],
  async mount(fixture) {
    await mountSettingsWithZoom(fixture, zoomPort(fixture, 1, 0.5));
    document.getElementById('settings-zoom')!.click();
  },
};

/** Fixed replay view: the bar looks as in a paused replay one quarter in. */
const REPLAY_VIEW: ReplayViewerUi['view'] = { tick: 900, length: 3600, playing: false, loading: false, doc: null };

const controlBar: LibraryCase = {
  ...decl('control-bar'), presentation: 'atom', cellHeight: 200, title: 'Control bar · shared bottom bar', group: 'Controls', owners: ['control-bar'],
  description: 'The one bottom control bar markup and stylesheet (controlBarHtml, control-bar.css) that the replay viewer and the zoom bar both build on. The zoom bar has a heading with a live value, a track and a row of buttons; the replay viewer puts its track and time into the row of buttons (#2819).',
  sources: [{ file: 'src/ui/components/control-bar.ts', symbol: 'controlBarHtml', selector: '.control-bar' }],
  capabilities: 'Both real screens mounted with fixture ports; each state isolates one bar.',
  obligations: ['A pixel check of the replay viewer bar is the replay-viewer visual scenario; this sheet only shows both users side by side.'],
  expectations: [
    { state: 'replay', selector: '#m-replay-viewer .control-bar', also: '#m-replay-viewer, #m-replay-viewer *' },
    { state: 'replay', selector: '#m-replay-viewer .control-bar-buttons #replay-toggle' },
    { state: 'zoom', selector: '#m-zoom .control-bar', also: '#m-zoom, #m-zoom *' },
    { state: 'zoom', selector: '#m-zoom .control-bar-buttons #zoom-save' },
  ],
  async mount(fixture) {
    const state = new URLSearchParams(location.search).get('state') ?? 'replay';
    if (state === 'zoom') {
      const { bar, ctx } = await mountSettingsWithZoom(fixture, zoomPort(fixture, 0.75, 0.5));
      bar.open(() => ctx.router.show('m-zoom'), () => fixture.emit({ name: 'zoom.closed' }));
      return;
    }
    const [{ mountReplayViewer }, { settingsFixture }] = await Promise.all([import('../../../src/ui/screens/replay-viewer'), import('../fixtures')]);
    const model = settingsFixture(fixture, 'default');
    const replayViewer: ReplayViewerUi = {
      view: REPLAY_VIEW, toggle: () => fixture.emit({ name: 'replay.toggle' }), pause: () => {},
      seek: tick => fixture.emit({ name: 'replay.seek', value: tick }), step: n => fixture.emit({ name: 'replay.step', value: n }), close: () => fixture.emit({ name: 'replay.close' }),
    };
    const handle = mountReplayViewer(menuRoot(), { ...model.ctx, replayViewer });
    model.ctx.router.register(handle.def, handle.el);
    model.ctx.router.show('m-replay-viewer');
    handle.render();
  },
};

const zoomCases: LibraryCase[] = [settingsZoom, zoomBar, controlBar];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = zoomCases;
