import type { DevicePorts, SessionQuery, UiActions } from '../context';
import type { Device } from '../../config/types';
import { renderChipLabel, disableChip, type ChipOption } from './chips';
import { profileDeviceOptions } from './device-options';
import { effectiveInputs, toggleInput, type InputSelection, type InputDevice } from '../../profile/input-selection';

type PickerPorts = Pick<DevicePorts, 'deviceEnv'> & { actions: Pick<UiActions, 'requestTilt'> };

// A render or any later click invalidates the previous permission request for this picker.
const intents = new WeakMap<HTMLElement, number>();
const visiblePicker = (el: HTMLElement) => el.isConnected && !el.closest('[hidden], .hidden');
const nextIntent = (el: HTMLElement): number => { const intent = (intents.get(el) ?? 0) + 1; intents.set(el, intent); return intent; };

/**
 * The one click guard both pickers share; only `commit` differs. A click counts while its picker is current, visible and
 * not superseded by a later render or click. A pad that vanished since the render is refused. Tilt is asked inside the
 * gesture when it is not yet chosen, and commits only on a grant.
 */
function guardChipClick(el: HTMLElement, b: HTMLButtonElement, ctx: PickerPorts, device: Device, chosen: () => boolean,
  current: () => boolean, commit: () => void): void {
  b.addEventListener('click', () => {
    const intent = nextIntent(el);
    const stillCurrent = () => current() && visiblePicker(el) && el.contains(b) && intents.get(el) === intent;
    if (!stillCurrent()) return;
    // A pad can vanish between render and click; the disabled state alone is not enough.
    if (device === 'gamepad' && !chosen() && (ctx.deviceEnv().gamepads ?? 0) < 1) { b.disabled = true; return; }
    const commitIfCurrent = () => { if (stillCurrent()) commit(); };
    if (device !== 'tilt' || chosen()) { commitIfCurrent(); return; }
    // Invoke synchronously inside the click: iOS requires the original user gesture.
    try { void Promise.resolve(ctx.actions.requestTilt()).then(ok => { if (ok) commitIfCurrent(); }).catch(() => {}); }
    catch { /* A failed permission request leaves the previous assignment usable. */ }
  });
}

/** Concrete assignments commit only after permission, while their original picker is current. */
export function deviceSelectionChips(el: HTMLElement, ctx: PickerPorts, options: readonly ChipOption<Device>[],
  selected: Device, set: (value: Device) => void, current: () => boolean): void {
  nextIntent(el);
  el.innerHTML = '';
  for (const option of options) {
    const b = document.createElement('button');
    b.className = 'chip' + (option.value === selected ? ' on' : '');
    renderChipLabel(b, option); b.title = option.tip ? option.label : option.title ?? option.label;
    if (option.disabled) disableChip(b, option);
    guardChipClick(el, b, ctx, option.value, () => option.value === selected, current, () => set(option.value));
    el.appendChild(b);
  }
}

/** The owner supplies current draft/profile state and rerenders after a committed change. `joined`: two or three devices are one strip (#3077); more stay buttons. */
export function inputSelectionChips(el: HTMLElement, ctx: DevicePorts & PickerPorts & { query: Pick<SessionQuery, 'tiltDenied'> }, selected: InputSelection,
  set: (value: InputSelection) => void, current: () => boolean = () => true,
  getSelected: () => InputSelection = () => selected, joined = false): void {
  nextIntent(el);
  el.innerHTML = '';
  const effective = effectiveInputs(selected, ctx, ctx.query.tiltDenied);
  const latest = () => effectiveInputs(getSelected(), ctx, ctx.query.tiltDenied);
  const options = profileDeviceOptions(ctx, selected[0] ?? effective[0]), strip = joined && options.length <= 3;
  if (joined) el.className = strip ? 'strip' : 'chips';
  for (const option of options) {
    const device = option.value as InputDevice;
    const b = document.createElement('button');
    const active = effective.includes(device);
    b.className = strip ? 'strip-opt' : 'chip' + (active ? ' on' : ''); renderChipLabel(b, option);
    if (device === 'wasd' || device === 'arrows') {
      // Retain the established 24 × 20 keyboard slot and its 6px text gap.
      const drawing = b.querySelector('.inline-icon');
      drawing?.classList.add('input-keyboard-icon');
      if (drawing?.nextSibling?.textContent === ' ') drawing.nextSibling.textContent = '';
    }
    if (option.title && !option.tip) b.title = option.title;
    if (option.disabled) disableChip(b, option);
    b.setAttribute('aria-pressed', String(active));
    guardChipClick(el, b, ctx, device, () => latest().includes(device), current, () => set(toggleInput(latest(), device)));
    el.appendChild(b);
  }
}
