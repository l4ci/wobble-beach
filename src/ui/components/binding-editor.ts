import { DEFAULT_BINDINGS, KEY_ACTIONS, type BindSet, type Bindings, type KeyAction } from '../../config/bindings';
import { buttonLabel, keyLabel } from '../../config/binding-labels';
import type { BindingRef } from '../../profile/bindings-rules';
import { t } from '../../i18n';
import type { TextKey } from '../../i18n';
import { tabRow } from './tab-row';

/**
 * Editor for the rebindable controls (#838): one visible set (WASD, arrows, gamepad), one real button per
 * action, and a status panel for the step in progress. A pure view model drives it; the owner keeps the state
 * (capture, conflict, save result) and calls `update` again. Nothing here reads input or storage.
 */

export type BindingPhase =
  | { kind: 'idle' }
  | { kind: 'capture'; action: KeyAction }
  /** `swap` is the whole result of swapping, or null when no valid swap exists (several owners, a required action emptied). */
  | { kind: 'conflict'; action: KeyAction; value: string | number; owners: readonly BindingRef[]; swap: Bindings | null }
  | { kind: 'reserved'; action: KeyAction; value: string | number }
  | { kind: 'reset-confirm' }
  | { kind: 'not-saved' };

export interface BindingEditorModel {
  set: BindSet;
  bindings: Readonly<Bindings>;
  /** Gamepad facts: capture needs a connected pad with the browser's standard layout. */
  pad: { connected: boolean; standard: boolean };
  phase: BindingPhase;
}

export interface BindingEditorActions {
  selectSet(set: BindSet): void;
  startCapture(action: KeyAction): void;
  cancel(): void;
  swap(): void;
  requestReset(): void;
  confirmReset(): void;
  retry(): void;
}

const SET_KEYS: Record<BindSet, TextKey> = { wasd: 'screens.settings.bindings.set.wasd', arrows: 'screens.settings.bindings.set.arrows', pad: 'screens.settings.bindings.set.pad' };
const ACTION_KEYS: Record<KeyAction, TextKey> = {
  left: 'screens.settings.bindings.action.left', right: 'screens.settings.bindings.action.right', jump: 'screens.settings.bindings.action.jump',
  jump2: 'screens.settings.bindings.action.jump2', trigger: 'screens.settings.bindings.action.trigger',
  aimUp: 'screens.settings.bindings.action.aimUp', aimDown: 'screens.settings.bindings.action.aimDown',
  aimLeft: 'screens.settings.bindings.action.aimLeft', aimRight: 'screens.settings.bindings.action.aimRight',
};
const SETS: readonly BindSet[] = ['wasd', 'arrows', 'pad'];

const valueLabel = (set: BindSet, value: string | number | null): string =>
  value === null ? t('screens.settings.bindings.unassigned') : set === 'pad' ? buttonLabel(value as number) : keyLabel(value as string);
const actionName = (action: KeyAction): string => t(ACTION_KEYS[action]);
const ownerName = (o: BindingRef): string => `${t(SET_KEYS[o.set])} · ${actionName(o.action)}`;

let editors = 0;

function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

export function mountBindingEditor(el: HTMLElement, model: BindingEditorModel, actions: BindingEditorActions): { update(next: BindingEditorModel): void } {
  const id = `bind-editor-${++editors}`;
  el.classList.add('bind-editor');
  const title = node('h3', 'bind-title section-head'), tabs = node('div'), status = node('div', 'bind-panel'), body = node('div', 'bind-body');
  // The status region exists from the start so a screen reader announces what is put into it.
  status.id = `${id}-status`; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
  el.append(title, tabs, status, body);

  function button(cls: string, text: string, focusId: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.textContent = text; b.dataset.focusId = focusId;
    b.addEventListener('click', onClick);
    return b;
  }

  function fillStatus(m: BindingEditorModel): void {
    const p = status;
    p.replaceChildren();
    const ph = m.phase, isPad = m.set === 'pad';
    const cancel = () => button('btn', t('screens.common.cancel'), 'cancel', actions.cancel);
    const list = (items: string[]): HTMLUListElement => { const ul = node('ul', 'bind-list'); for (const s of items) ul.append(node('li', '', s)); return ul; };
    if (ph.kind === 'capture') {
      p.append(node('p', 'bind-who', actionName(ph.action)), node('p', 'bind-prompt', t(isPad ? 'screens.settings.bindings.capture.pad' : 'screens.settings.bindings.capture.key')), cancel());
    } else if (ph.kind === 'conflict') {
      const key = valueLabel(m.set, ph.value);
      p.append(node('p', 'bind-lead', t('screens.settings.bindings.conflict.used', { key })), list(ph.owners.map(ownerName)));
      if (ph.swap) {
        const lines: string[] = [];
        for (const s of SETS) for (const a of KEY_ACTIONS) {
          const from = m.bindings[s][a], to = ph.swap[s][a];
          if (from !== to) lines.push(`${t(SET_KEYS[s])} · ${actionName(a)}: ${valueLabel(s, from)} → ${valueLabel(s, to)}`);
        }
        p.append(node('p', 'bind-lead', t('screens.settings.bindings.conflict.preview')), list(lines));
        const buttons = node('div', 'bind-buttons'); buttons.append(button('btn primary', t('screens.settings.bindings.swap'), 'swap', actions.swap), cancel()); p.append(buttons);
      } else {
        p.append(node('p', 'bind-warn', t(isPad ? 'screens.settings.bindings.conflict.multi.pad' : 'screens.settings.bindings.conflict.multi.key', { key })), cancel());
      }
    } else if (ph.kind === 'reserved') {
      p.append(node('p', 'bind-warn', t(isPad ? 'screens.settings.bindings.reserved.pad' : 'screens.settings.bindings.reserved.key', { key: valueLabel(m.set, ph.value) })), cancel());
    } else if (ph.kind === 'reset-confirm') {
      p.append(node('p', 'bind-lead', t('screens.settings.bindings.reset.confirm')));
      const row = node('div', 'bind-buttons'); row.append(button('btn danger-fill', t('screens.settings.bindings.reset.go'), 'reset-go', actions.confirmReset), cancel()); p.append(row);
    } else if (ph.kind === 'not-saved') {
      p.append(node('p', 'bind-warn', t('screens.settings.bindings.notSaved')), node('p', 'bind-hint', t('screens.settings.bindings.notSaved.hint')), button('btn primary', t('screens.settings.bindings.retry'), 'retry', actions.retry));
    }
  }

  function rows(m: BindingEditorModel): HTMLElement {
    const ul = node('ul', 'bind-rows menu-card');
    const fixed = m.set === 'pad' && m.pad.connected && !m.pad.standard;
    const locked = m.set === 'pad' && (!m.pad.connected || fixed);
    const table = fixed ? DEFAULT_BINDINGS.pad : m.bindings[m.set];
    const capturing = m.phase.kind === 'capture' || m.phase.kind === 'conflict' || m.phase.kind === 'reserved' ? m.phase.action : null;
    for (const a of KEY_ACTIONS) {
      const value = valueLabel(m.set, table[a]);
      const b = button('bind-row', '', `row:${a}`, () => actions.startCapture(a));
      b.setAttribute('aria-label', t('screens.settings.bindings.row', { action: actionName(a), key: value }));
      if (capturing === a) { b.classList.add('capturing'); b.setAttribute('aria-describedby', `${id}-status`); }
      b.disabled = locked;
      const cap = node('kbd', 'keycap' + (table[a] === null ? ' empty' : ''), capturing === a && m.phase.kind === 'capture' ? '…' : value);
      b.append(node('span', 'bind-name', actionName(a)), cap, node('span', 'bind-change', t('screens.settings.bindings.change')));
      b.lastElementChild?.setAttribute('aria-hidden', 'true');
      const li = node('li'); li.append(b); ul.append(li);
    }
    return ul;
  }

  // Primitives, not the model: an owner may mutate one model object and call update again.
  let lastKind: BindingPhase['kind'] | null = null, lastAction: KeyAction | null = null;
  function update(m: BindingEditorModel): void {
    const had = el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.focusId ?? null : null;
    title.textContent = t('screens.settings.bindings.title');
    tabs.setAttribute('aria-label', t('screens.settings.bindings.set.label'));
    tabRow(tabs, SETS.map(s => ({ id: s, label: t(SET_KEYS[s]) })), m.set, s => actions.selectSet(s as BindSet));
    body.replaceChildren();
    const ph = m.phase;
    // The step in progress sits above the list: Cancel and Swap stay in view on a short landscape screen.
    fillStatus(m);
    if (m.set === 'pad') {
      body.append(node('p', 'bind-note', t(!m.pad.connected ? 'screens.settings.bindings.pad.disconnected' : !m.pad.standard ? 'screens.settings.bindings.pad.nonstandard' : 'screens.settings.bindings.pad.stick')));
    }
    body.append(rows(m));
    body.append(node('p', 'bind-note', t('screens.settings.bindings.note')));
    const foot = node('div', 'bind-foot');
    const reset = button('btn', t('screens.settings.bindings.reset'), 'reset', actions.requestReset);
    if (ph.kind === 'reset-confirm') reset.setAttribute('aria-expanded', 'true');
    foot.append(reset); body.append(foot);
    // A rebuild must not drop the focus: put it back, or on the row that opened the step the player just left.
    const prevAction = lastAction;
    const find = (focusId: string) => el.querySelector<HTMLElement>(`[data-focus-id="${focusId}"]`);
    const target = had && (find(had) ?? (prevAction ? find(`row:${prevAction}`) : null) ?? find('reset'));
    if (target && !(target as HTMLButtonElement).disabled) target.focus();
    if (ph.kind !== 'idle' && lastKind !== ph.kind) status.scrollIntoView?.({ block: 'nearest' });
    lastKind = ph.kind; lastAction = 'action' in ph ? ph.action : null;
  }
  update(model);
  return { update };
}
