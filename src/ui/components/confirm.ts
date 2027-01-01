import { $, esc } from '../dom';
import { t } from '../../i18n';
import type { TextKey } from '../../i18n';

export interface ConfirmOptions {
  /** Id of a box whose `hidden` mirrors the inverse of the trigger's; cancel and go live inside it. */
  box?: string;
  /** Seconds until the go button turns active (default 5); `0` enables it at once and leaves its label alone. */
  countdown?: number;
  /** Called whenever the confirm row opens or collapses, whatever caused it. */
  onToggle?: (open: boolean) => void;
  /** Runs after the cancel button closes the box (not after go). */
  onCancel?: () => void;
}

// Dangerous actions: trigger → "Cancel" + "Really …" (active only after the countdown)
const confirmTimers: Record<string, ReturnType<typeof setInterval>> = {};
const confirmLabels: Record<string, TextKey> = {};
const confirmOpts: Record<string, ConfirmOptions> = {};

/** Markup of a white button with red text that expands to a box with one sentence and a cancel/go row. Wire it with `setupConfirm(id, goKey, …, { box: id + '-box' })`. */
export function dangerAsk(id: string, labelKey: TextKey, textKey: TextKey, goKey: TextKey, footIcon = ''): string {
  // `footIcon`: the trigger is a side action of a footer (components/foot-bar.css).
  const icon = footIcon ? ` data-foot-icon="${footIcon}" data-i18n-title="${labelKey}"` : '';
  return `<button class="danger" id="${id}" type="button" data-i18n="${labelKey}"${icon}></button>`
    + `<div class="dzbox" id="${id}-box" role="group" aria-labelledby="${id}" hidden><p id="${id}-text">${esc(t(textKey))}</p>`
    + `<div class="row"><button id="${id}-cancel" data-i18n="screens.common.cancel"></button><button id="${id}-go" class="danger-fill" disabled data-i18n="${goKey}"></button></div></div>`;
}

/** Markup of an inline confirm row: the trigger in red text, then a hidden cancel and a hidden, disabled go button beside it (the go label comes from the countdown). Wire it with `setupConfirm(id, goKey, …)` without `box`. `triggerClass` adds classes to the trigger only. */
export function confirmButtons(id: string, labelKey: TextKey, triggerClass = '', triggerIcon = ''): string {
  // An icon trigger (drawn markup, `aria-hidden`) keeps the label as its accessible name.
  const trigger = triggerIcon ? `<button id="${id}" class="btn danger${triggerClass ? ` ${triggerClass}` : ''}" aria-label="${esc(t(labelKey))}">${triggerIcon}</button>`
    : `<button id="${id}" class="btn danger${triggerClass ? ` ${triggerClass}` : ''}">${esc(t(labelKey))}</button>`;
  return trigger
    + `<button id="${id}-cancel" class="btn" hidden>${esc(t('screens.common.cancel'))}</button>`
    + `<button id="${id}-go" class="btn danger-fill" hidden disabled></button>`;
}

export function resetConfirmIdle(id: string): void {
  clearInterval(confirmTimers[id]); delete confirmTimers[id];
  const { box, onToggle } = confirmOpts[id] ?? {};
  $(id).hidden = false; $<HTMLButtonElement>(id + '-go').disabled = true;
  if (box) $(box).hidden = true; else { $(id + '-cancel').hidden = true; $(id + '-go').hidden = true; }
  onToggle?.(false);
}

/** Opens the confirm row and starts its countdown; also the entry for state-driven opens. */
export function openConfirm(id: string): void {
  const { box, countdown = 5, onToggle } = confirmOpts[id] ?? {}, labelKey = confirmLabels[id];
  const go = $<HTMLButtonElement>(id + '-go');
  clearInterval(confirmTimers[id]); delete confirmTimers[id];
  $(id).hidden = true;
  if (box) $(box).hidden = false; else { $(id + '-cancel').hidden = false; go.hidden = false; }
  if (countdown <= 0) go.disabled = false;
  else {
    let left = countdown; go.disabled = true; go.textContent = `${t(labelKey)} (${left})`;
    confirmTimers[id] = setInterval(() => {
      left--;
      if (left > 0) { go.textContent = `${t(labelKey)} (${left})`; return; }
      clearInterval(confirmTimers[id]); delete confirmTimers[id]; go.textContent = t(labelKey); go.disabled = false;
    }, 1000);
  }
  // A native tap may have blurred the trigger: move focus explicitly instead of trusting activeElement.
  if (box) $(id + '-cancel').focus();
  onToggle?.(true);
}

/** `labelKey`: text of the "Really …" button; it is resolved again on every step so a language change mid-countdown takes effect. */
export function setupConfirm(id: string, labelKey: TextKey, onConfirm: () => void, opts: ConfirmOptions = {}): void {
  wireConfirm(id, labelKey, onConfirm, opts);
  $(id).addEventListener('click', () => openConfirm(id));
}

/** Like `setupConfirm`, but the trigger opens nothing itself: its owner calls `openConfirm(id)` only when it must ask (the bracket asks only while the tournament runs). */
export function wireConfirm(id: string, labelKey: TextKey, onConfirm: () => void, opts: ConfirmOptions = {}): void {
  const go = $<HTMLButtonElement>(id + '-go');
  confirmLabels[id] = labelKey; confirmOpts[id] = opts;
  $(id + '-cancel').addEventListener('click', () => { resetConfirmIdle(id); if (opts.box) $(id).focus(); opts.onCancel?.(); });
  go.addEventListener('click', () => { if (go.disabled) return; resetConfirmIdle(id); onConfirm(); });
}
