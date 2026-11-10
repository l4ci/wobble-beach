import { t } from '../../i18n';
import { runAfterPick } from './chips';

const CHECK = '<svg viewBox="0 0 16 16" fill="none" stroke="var(--ink)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5"/></svg>';

export interface ToggleSwitchOptions { labelledBy?: string; disabled?: boolean }

/**
 * One on/off switch (role="switch") for a boolean setting. The host is rebuilt on every call.
 * A click, or Space/Enter (a native button click), toggles it, calls `onChange` with the new
 * value and then runs the chips' after-pick hook (save settings, redraw the view).
 */
export function toggleSwitch(el: HTMLElement, checked: boolean, onChange: (v: boolean) => void, opts: ToggleSwitchOptions = {}): HTMLButtonElement {
  el.innerHTML = '';
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'swt';
  b.setAttribute('role', 'switch');
  if (opts.labelledBy) b.setAttribute('aria-labelledby', opts.labelledBy);
  const knob = document.createElement('span'); knob.className = 'swknob'; knob.innerHTML = CHECK;
  const txt = document.createElement('span'); txt.className = 'txt';
  b.appendChild(knob); b.appendChild(txt);
  let on = checked;
  const paint = (): void => {
    b.setAttribute('aria-checked', on ? 'true' : 'false');
    txt.textContent = t(on ? 'screens.common.on' : 'screens.common.off');
  };
  paint();
  if (opts.disabled) b.disabled = true;
  b.addEventListener('click', () => {
    if (b.disabled) return;
    on = !on;
    paint(); onChange(on); runAfterPick(el);
  });
  el.appendChild(b);
  return b;
}
