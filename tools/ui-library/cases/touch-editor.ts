import { decl } from './touch-editor.decl';
export { order } from './touch-editor.decl';
import type { FixtureContext, LibraryCase, StateViewport } from '../types';
import type { TouchEditorUi } from '../../../src/ui/contracts/touch-editor';
import { t } from '../../../src/i18n';

const UPRIGHT: StateViewport = { width: 390, height: 844 }, SIDEWAYS: StateViewport = { width: 844, height: 390 };
const NOTE = 'View fixture: the saved places are empty and Done is captured as an event; no court is drawn and nothing is stored.';

function port(fixture: FixtureContext, cross: boolean): TouchEditorUi {
  return {
    view: () => ({ cross, react: true }),
    load: () => ({ landscape: {}, portrait: {} }),
    save: () => { fixture.emit({ name: 'touch.save' }); return true; },
  };
}

const copyOf = (control: string): HTMLElement => document.querySelector<HTMLElement>(`#m-touch [data-te="${control}"]`)!;
const middle = (control: string): { clientX: number; clientY: number } => {
  const box = copyOf(control).getBoundingClientRect();
  return { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
};
function finger(type: string, at: { clientX: number; clientY: number }): void {
  document.querySelector('#m-touch .te-layer')!.dispatchEvent(new PointerEvent(type, { ...at, pointerId: 1, bubbles: true }));
}

const editor: LibraryCase = {
  ...decl('touch-editor'), title: 'Arrange controls · editor over the court', group: 'Screens', owners: ['m-touch'],
  description: `Copies of the touch controls with the game's own classes, a bar with Cancel, Reset, Mirror, Try and Done, and the sliders for size and visibility of the selected control. A control on another one turns red and goes back. ${NOTE}`,
  sources: [{ file: 'src/ui/screens/touch-editor.ts', symbol: 'mountTouchEditor', selector: '#m-touch' }],
  capabilities: 'Real editor factory with a fixture port; each state is one device size.',
  obligations: ['Drag, pinch, refusal, save and reload are checked in the game by tests/visual/touch-editor.spec.ts.'],
  viewports: { upright: UPRIGHT, sideways: SIDEWAYS, selected: SIDEWAYS, crouch: UPRIGHT, 'no-space': UPRIGHT, cross: UPRIGHT },
  expectations: [
    { state: 'upright', selector: '#m-touch [data-te="jump"]:not([hidden])' },
    { state: 'upright', selector: '#te-title', text: () => t('screens.touchEditor.title') },
    { state: 'sideways', selector: '#m-touch [data-te="crouch"]:not([hidden])' },
    { state: 'selected', selector: '#m-touch [data-te="jump"].te-sel' },
    { state: 'selected', selector: '#te-tune:not([hidden])' },
    { state: 'crouch', selector: '#te-tag', text: () => `${t('screens.touchEditor.name.crouch')} · ${t('screens.touchEditor.crouchModes')}` },
    { state: 'no-space', selector: '#m-touch [data-te="jump"].te-bad' },
    { state: 'cross', selector: '#m-touch [data-te="cross"]:not([hidden])' },
  ],
  async mount(fixture) {
    const state = new URLSearchParams(location.search).get('state') ?? 'upright';
    const [{ mountTouchEditor }, { settingsFixture }] = await Promise.all([import('../../../src/ui/screens/touch-editor'), import('../fixtures')]);
    const model = settingsFixture(fixture, 'default');
    const handle = mountTouchEditor(document.getElementById('menu')!, { touchEditor: port(fixture, state === 'cross') });
    model.ctx.router.register(handle.def, handle.el);
    handle.open(() => model.ctx.router.show('m-touch'), () => fixture.emit({ name: 'touch.closed' }));
    // Synthetic pointers cannot be captured.
    document.querySelector<HTMLElement>('#m-touch .te-layer')!.setPointerCapture = () => {};
    if (state === 'selected') { const at = middle('jump'); finger('pointerdown', at); finger('pointerup', at); }
    if (state === 'crouch') { const at = middle('crouch'); finger('pointerdown', at); finger('pointerup', at); }
    if (state === 'no-space') { finger('pointerdown', middle('jump')); finger('pointermove', middle('stick')); }
  },
};

const settingsArrange: LibraryCase = {
  ...decl('settings-arrange'), title: 'Settings · Arrange controls', group: 'Screens', owners: ['m-settings'],
  description: 'Input tab row that opens the controls editor: always on, except in a paused match with two people: there the reason stands under it and a tap says it.',
  sources: [{ file: 'src/ui/screens/settings.ts', symbol: 'mountSettings', selector: '#r-tc' }],
  capabilities: 'Real Settings screen on a touch device with a fixture port per state.',
  obligations: [],
  expectations: [
    { state: 'ready', selector: '#settings-arrange[aria-disabled=false]' },
    { state: 'ready', selector: '#settings-arrange-note', text: () => t('screens.touchEditor.note') },
    { state: 'blocked', selector: '#settings-arrange[aria-disabled=true]' },
    { state: 'blocked', selector: '#settings-arrange-note', text: () => t('screens.touchEditor.blocked') },
  ],
  async mount(fixture) {
    const state = new URLSearchParams(location.search).get('state') ?? 'ready';
    const [{ mountSettings }, { settingsFixture, settingsBindings }] = await Promise.all([import('../../../src/ui/screens/settings'), import('../fixtures')]);
    const model = settingsFixture(fixture, 'default');
    // Only two people in a paused match switch the button off.
    const blocked = state === 'blocked';
    const ctx = { ...model.ctx, hasCoarse: true, query: { ...model.ctx.query, twoHumans: () => blocked, inputSelection: () => ['touch' as const] } };
    if (blocked) model.ctx.session.devs.splice(0, 2, 'touch', 'touch');
    const settings = mountSettings(fixture.card, ctx, undefined, settingsBindings, undefined, { open: () => fixture.emit({ name: 'touch.open' }) });
    ctx.router.register(settings.def, settings.el);
    settings.show(blocked
      ? { kind: 'pause', profileIdentity: null, mode: '2p', matchIdentity: 1, runner: null, roomCode: '' }
      : { kind: 'screen', screen: 'm-step1', profileIdentity: null });
    document.getElementById('settings-tab-input')!.click();
  },
};

const touchEditorCases: LibraryCase[] = [editor, settingsArrange];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = touchEditorCases;
