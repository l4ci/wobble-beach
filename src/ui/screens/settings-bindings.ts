import { DEFAULT_BINDINGS, cloneBindings, type Bindings, type KeyAction } from '../../config/bindings';
import { conflictsOf, isReservedButton, isReservedKey, swapBinding } from '../../profile/bindings-rules';
import { mountBindingEditor, type BindingEditorModel, type BindingPhase } from '../components/binding-editor';
import type { BindingPadPort, SessionView, UiActions } from '../context';

/**
 * Owner of the binding editor in Settings → Input (#838). It keeps the visible set and the step in progress, reads
 * keys and pad buttons while a row captures, applies the result through the rules (reserved, conflict, swap) and
 * saves. The session table changes at once, so a failed save still plays with the new keys; the panel says
 * "Not saved" and offers Retry.
 *
 * While a row captures, every key goes to the capture: a window listener in the capture phase stops it before the
 * game's keyboard adapter and the menu see it, and swallows the matching key release. Escape cancels; so do Cancel,
 * B on the pad, losing the pad, a lost window focus, another settings tab and leaving Settings (`cancel`).
 */

export interface SettingsBindingsPorts {
  session: Pick<SessionView, 'bindings'>;
  actions: Pick<UiActions, 'saveBindings'>;
  bindingPad: BindingPadPort;
  /** A capture is about to start: the owner of the shared pad capture slot (the side claim) ends its own step first. */
  onCapture?: () => void;
}

export interface SettingsBindingsHandle {
  /** Redraws from the session table and the live pad state; the step in progress stays. */
  render(): void;
  /** Ends any step in progress (capture, conflict, reserved, reset question) and returns to the list. */
  cancel(): void;
  /** The last save failed and was not retried: the panel says "Not saved". It outlives `cancel`, so the screen can show it with the panel closed. */
  notSaved(): boolean;
}

/** Where a capture listens for keys and focus loss. */
export type BindingKeySource = Pick<Window, 'addEventListener' | 'removeEventListener'>;

/**
 * `visible`: the editor is on screen (Settings open on the Input tab); pad events redraw only then.
 * `changed`: the table was replaced (the screen redraws what shows keys, e.g. the reaction hint).
 * `keys`: the game captures on the global window (`globalThis`); the UI library passes one frame cell, so a capture there takes only the
 * keys pressed inside that cell and the rest of the catalogue frame keeps its keyboard.
 */
export function mountSettingsBindings(host: HTMLElement, ctx: SettingsBindingsPorts, visible: () => boolean, changed: () => void, keys: BindingKeySource = globalThis): SettingsBindingsHandle {
  const model: BindingEditorModel = { set: 'wasd', bindings: ctx.session.bindings, pad: ctx.bindingPad.state(), phase: { kind: 'idle' } };
  /** Ends the running capture: key listener and pad capture. */
  let stopCapture: (() => void) | null = null;
  /** Codes whose key press the capture swallowed; their release is swallowed too. */
  const swallowed = new Set<string>();
  /** Only the newest save may report its result. */
  let saves = 0;

  const editor = mountBindingEditor(host, model, {
    selectSet: set => { endCapture(); model.set = set; setPhase(model.phase.kind === 'not-saved' ? model.phase : { kind: 'idle' }); },
    startCapture,
    cancel,
    swap: () => { const ph = model.phase; if (ph.kind === 'conflict' && ph.swap) apply(ph.swap); },
    requestReset: () => { endCapture(); setPhase({ kind: 'reset-confirm' }); },
    confirmReset: () => apply(cloneBindings(DEFAULT_BINDINGS)),
    retry: () => apply(ctx.session.bindings),
  });

  function render(): void {
    model.bindings = ctx.session.bindings;
    model.pad = ctx.bindingPad.state();
    editor.update(model);
  }
  function setPhase(phase: BindingPhase): void {
    const from = 'action' in model.phase ? model.phase.action : null;
    model.phase = phase; render();
    // A clicked panel button that WebKit never focused leaves the focus nowhere when the panel empties: back to the row.
    if (from && phase.kind === 'idle' && visible() && (!document.activeElement || document.activeElement === document.body)) {
      host.querySelector<HTMLElement>(`[data-focus-id="row:${from}"]`)?.focus();
    }
  }

  function onKeyUp(e: KeyboardEvent): void {
    if (!swallowed.delete(e.code)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (swallowed.size === 0) releaseKeys();
  }
  /** Without focus no release arrives: forget the swallowed keys. */
  function releaseKeys(): void { swallowed.clear(); keys.removeEventListener('keyup', onKeyUp, true); keys.removeEventListener('blur', releaseKeys); }
  function onKeyDown(e: KeyboardEvent): void {
    e.preventDefault(); e.stopImmediatePropagation();
    // The Enter that opened the row may repeat; a repeat is never a choice, and its release belongs to the menu.
    if (e.repeat || !e.code) return;
    if (swallowed.size === 0) { keys.addEventListener('keyup', onKeyUp, true); keys.addEventListener('blur', releaseKeys); }
    swallowed.add(e.code);
    if (e.code === 'Escape') { cancel(); return; }
    if (model.set !== 'pad') choose(e.code);
  }

  function startCapture(action: KeyAction): void {
    endCapture();
    ctx.onCapture?.();
    if (model.set === 'pad') {
      const pad = model.pad;
      if (!pad.connected || !pad.standard) return;
      const stopPad = ctx.bindingPad.capture(index => choose(index), cancel);
      stopCapture = () => { stopPad(); stopKeys(); };
    } else stopCapture = stopKeys;
    keys.addEventListener('keydown', onKeyDown, true);
    keys.addEventListener('blur', cancel);
    setPhase({ kind: 'capture', action });
  }
  function stopKeys(): void { keys.removeEventListener('keydown', onKeyDown, true); keys.removeEventListener('blur', cancel); }
  function endCapture(): void { const stop = stopCapture; stopCapture = null; stop?.(); }

  function choose(value: string | number): void {
    const ph = model.phase;
    if (ph.kind !== 'capture') return;
    endCapture();
    const set = model.set, action = ph.action, table = ctx.session.bindings;
    if (set === 'pad' ? isReservedButton(value as number) : isReservedKey(value as string)) { setPhase({ kind: 'reserved', action, value }); return; }
    if (table[set][action] === value) { setPhase({ kind: 'idle' }); return; }
    const owners = conflictsOf(table, set, action, value), next = swapBinding(table, set, action, value);
    if (owners.length > 0) { setPhase({ kind: 'conflict', action, value, owners, swap: next }); return; }
    // A free, unreserved value always makes a valid table; the rules return null only for a broken one.
    if (next) apply(next); else setPhase({ kind: 'idle' });
  }

  function apply(next: Bindings): void {
    const save = ++saves;
    const saved = ctx.actions.saveBindings(next);   // the session holds `next` from here on, saved or not
    setPhase({ kind: 'idle' });
    changed();
    void saved.catch(() => false).then(ok => { if (save === saves && !ok) { setPhase({ kind: 'not-saved' }); changed(); } });
  }

  function cancel(): void {
    endCapture();
    if (model.phase.kind !== 'idle' && model.phase.kind !== 'not-saved') setPhase({ kind: 'idle' });
  }

  addEventListener('gamepadconnected', () => { if (visible()) render(); });
  addEventListener('gamepaddisconnected', () => { if (visible()) render(); });
  return { render, cancel, notSaved: () => model.phase.kind === 'not-saved' };
}
