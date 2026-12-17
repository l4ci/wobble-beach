import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BINDINGS, cloneBindings, type Bindings } from '../../../src/config/bindings';
import type { BindingEditorActions, BindingEditorModel } from '../../../src/ui/components/binding-editor';
import { mountSettingsBindings } from '../../../src/ui/screens/settings-bindings';
import { stubDocument } from './fake-dom';

/** The editor view is tested on its own; here it only hands over the actions and records each model it draws. */
const view: { actions: BindingEditorActions | null; drawn: BindingEditorModel[] } = { actions: null, drawn: [] };
vi.mock('../../../src/ui/components/binding-editor', () => ({
  mountBindingEditor: (_el: unknown, model: BindingEditorModel, actions: BindingEditorActions) => {
    view.actions = actions; view.drawn.push(structuredClone(model));
    return { update: (m: BindingEditorModel) => { view.drawn.push(structuredClone(m)); } };
  },
}));

let win: EventTarget;
/** The focus as the owner sees it: a row by default; `body` after a panel button WebKit never focused went away. */
const focus = { row: {}, calls: [] as string[] };
beforeEach(() => {
  win = new EventTarget();
  vi.stubGlobal('addEventListener', win.addEventListener.bind(win));
  vi.stubGlobal('removeEventListener', win.removeEventListener.bind(win));
  stubDocument({ activeElement: focus.row, body: {} });
  focus.calls = [];
  view.actions = null; view.drawn = [];
});
afterEach(() => vi.unstubAllGlobals());

function key(type: 'keydown' | 'keyup', code: string, repeat = false): Event {
  const e = Object.assign(new Event(type, { cancelable: true }), { code, repeat });
  win.dispatchEvent(e);
  return e;
}
const last = (): BindingEditorModel => view.drawn[view.drawn.length - 1];
const act = (): BindingEditorActions => view.actions!;

function setup(o: { save?: boolean | (() => Promise<boolean>); pad?: { connected: boolean; standard: boolean } } = {}) {
  const session: { bindings: Bindings } = { bindings: cloneBindings(DEFAULT_BINDINGS) };
  const saved: Bindings[] = [];
  const pad = { onButton: null as ((i: number) => void) | null, onCancel: null as (() => void) | null, stops: 0 };
  const changed = vi.fn();
  const host = { querySelector: (sel: string) => ({ focus: () => focus.calls.push(sel) }) } as unknown as HTMLElement;
  const handle = mountSettingsBindings(host, {
    session,
    actions: { saveBindings: b => { session.bindings = b; saved.push(b); return typeof o.save === 'function' ? o.save() : Promise.resolve(o.save ?? true); } },
    bindingPad: { capture: (onButton, onCancel) => { pad.onButton = onButton; pad.onCancel = onCancel; return () => { pad.stops++; }; }, state: () => o.pad ?? { connected: true, standard: true } },
  }, () => true, changed);
  return { session, saved, pad, changed, handle };
}

describe('settings binding owner (#838)', () => {
  it('captures a key, saves the new table and stops every key from reaching the game', () => {
    const s = setup();
    act().startCapture('jump');
    expect(last().phase).toEqual({ kind: 'capture', action: 'jump' });
    // Node's EventTarget has no capture phase: the game's listeners come after the owner's, as in the page.
    const game = vi.fn(); win.addEventListener('keydown', game);
    const down = key('keydown', 'KeyJ');
    win.addEventListener('keyup', game);
    expect(down.defaultPrevented).toBe(true);
    expect(s.saved.map(b => b.wasd.jump)).toEqual(['KeyJ']);
    expect(last().phase.kind).toBe('idle');
    expect(last().bindings.wasd.jump).toBe('KeyJ');
    expect(s.changed).toHaveBeenCalled();
    key('keyup', 'KeyJ');             // the release of the captured key is swallowed too
    expect(game).not.toHaveBeenCalled();
    key('keydown', 'KeyK');           // after the capture keys pass again
    expect(game).toHaveBeenCalledTimes(1);
  });

  it('ignores the repeating Enter that opened the row and lets its release through', () => {
    const s = setup();
    act().startCapture('jump');
    key('keydown', 'Enter', true);
    expect(last().phase.kind).toBe('capture');
    const game = vi.fn(); win.addEventListener('keyup', game);
    key('keyup', 'Enter');
    expect(game).toHaveBeenCalledTimes(1);
    key('keydown', 'KeyJ');
    expect(s.saved).toHaveLength(1);
  });

  it('Escape cancels without saving; the same key returns to the list', () => {
    const s = setup();
    act().startCapture('jump');
    key('keydown', 'Escape');
    expect(last().phase.kind).toBe('idle');
    act().startCapture('jump');
    key('keydown', 'KeyW');
    expect(last().phase.kind).toBe('idle');
    expect(s.saved).toHaveLength(0);
  });

  it('a reserved key shows the reserved step; a used key offers the swap, which applies at once', () => {
    const s = setup();
    act().startCapture('jump');
    key('keydown', 'Tab');
    expect(last().phase).toEqual({ kind: 'reserved', action: 'jump', value: 'Tab' });
    act().cancel();
    act().startCapture('left');
    key('keydown', 'KeyD');
    const ph = last().phase;
    expect(ph.kind).toBe('conflict');
    if (ph.kind !== 'conflict') return;
    expect(ph.owners).toEqual([{ set: 'wasd', action: 'right' }]);
    act().swap();
    expect(s.saved).toHaveLength(1);
    expect([s.session.bindings.wasd.left, s.session.bindings.wasd.right]).toEqual(['KeyD', 'KeyA']);
  });

  it('a failed save keeps the new keys, says Not saved, and Retry saves again', async () => {
    let ok = false;
    const s = setup({ save: () => Promise.resolve(ok) });
    act().startCapture('jump');
    key('keydown', 'KeyJ');
    await vi.waitFor(() => expect(last().phase.kind).toBe('not-saved'));
    expect(s.session.bindings.wasd.jump).toBe('KeyJ');
    ok = true;
    act().retry();
    await Promise.resolve(); await Promise.resolve();
    expect(last().phase.kind).toBe('idle');
    expect(s.saved).toHaveLength(2);
  });

  it('Reset all restores every set after the question', () => {
    const s = setup();
    act().startCapture('jump'); key('keydown', 'KeyJ');
    act().selectSet('pad'); act().startCapture('jump'); s.pad.onButton!(2);
    expect(s.session.bindings.pad.jump).toBe(2);
    act().requestReset();
    expect(last().phase.kind).toBe('reset-confirm');
    act().confirmReset();
    expect(s.session.bindings).toEqual(DEFAULT_BINDINGS);
  });

  it('pad capture: a button binds, B cancels, Escape ends it, and no pad means no capture', () => {
    const s = setup();
    act().selectSet('pad');
    act().startCapture('trigger');
    s.pad.onCancel!();
    expect(last().phase.kind).toBe('idle');
    act().startCapture('trigger');
    key('keydown', 'KeyJ');                // keys do not bind a pad action
    expect(last().phase.kind).toBe('capture');
    key('keydown', 'Escape');
    expect(last().phase.kind).toBe('idle');
    expect(s.pad.stops).toBeGreaterThan(0);
    act().startCapture('jump'); s.pad.onButton!(9);
    expect(last().phase).toEqual({ kind: 'reserved', action: 'jump', value: 9 });
    const none = setup({ pad: { connected: false, standard: true } });
    act().selectSet('pad'); act().startCapture('jump');
    expect(last().phase.kind).toBe('idle');
    expect(none.pad.onButton).toBeNull();
  });

  it('a lost window focus or the screen ending the step cancels it', () => {
    const s = setup();
    act().startCapture('jump');
    win.dispatchEvent(new Event('blur'));
    expect(last().phase.kind).toBe('idle');
    act().requestReset();
    s.handle.cancel();
    expect(last().phase.kind).toBe('idle');
    act().startCapture('jump');
    s.handle.cancel();
    const game = vi.fn(); win.addEventListener('keydown', game);
    key('keydown', 'KeyJ');
    expect(game).toHaveBeenCalledTimes(1);
    expect(s.saved).toHaveLength(0);
  });

  it('puts the focus back on the row when the step ends with the focus nowhere (WebKit click on a panel button)', () => {
    setup();
    act().startCapture('left');
    key('keydown', 'KeyD');
    stubDocument({ activeElement: (document as unknown as { body: object }).body, body: (document as unknown as { body: object }).body });
    act().cancel();
    expect(focus.calls).toEqual(['[data-focus-id="row:left"]']);
  });

  it('tells the screen before each capture starts, so a pad side claim waiting on the same pad slot ends first (#2589)', () => {
    const s = setup();
    const order: string[] = [];
    const ports = { onCapture: () => order.push('claim ended') };
    const host = { querySelector: () => null } as unknown as HTMLElement;
    const h = mountSettingsBindings(host, {
      session: s.session, actions: { saveBindings: () => Promise.resolve(true) },
      bindingPad: { capture: () => { order.push('pad capture'); return () => {}; }, state: () => ({ connected: true, standard: true }) }, ...ports,
    }, () => true, () => {});
    act().selectSet('pad'); act().startCapture('jump');
    expect(order).toEqual(['claim ended', 'pad capture']);
    h.cancel();
  });

  it('keeps Not saved after cancel, tells the screen when the save fails, and clears it on a good retry (#2589)', async () => {
    let ok = false;
    const s = setup({ save: () => Promise.resolve(ok) });
    expect(s.handle.notSaved()).toBe(false);
    act().startCapture('jump');
    key('keydown', 'KeyJ');
    await vi.waitFor(() => expect(s.handle.notSaved()).toBe(true));
    expect(s.changed.mock.calls.length).toBeGreaterThanOrEqual(2);   // once at the save, once at its failure
    s.handle.cancel();                      // the panel closing must not hide the state
    expect(s.handle.notSaved()).toBe(true);
    ok = true;
    act().retry();
    await vi.waitFor(() => expect(s.handle.notSaved()).toBe(false));
  });
});
