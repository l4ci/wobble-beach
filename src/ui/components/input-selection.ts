import type { DevicePorts, SessionQuery, UiActions } from '../context';
import type { Device } from '../../config/types';
import { renderChipLabel, disableChip, type ChipOption } from './chips';
import { profileDeviceOptions } from './device-options';
import { effectiveInputs, toggleInput, type InputSelection, type InputDevice } from '../../profile/input-selection';

// A render or any later click invalidates the previous permission request for this picker.
const intents = new WeakMap<HTMLElement, number>();
const visiblePicker = (el: HTMLElement) => el.isConnected && !el.closest('[hidden], .hidden');

/** Concrete assignments commit only after permission, while their original picker is current. */
export function deviceSelectionChips(el: HTMLElement, ctx: { actions: Pick<UiActions, 'requestTilt'> }, options: readonly ChipOption<Device>[],
  selected: Device, set: (value: Device) => void, current: () => boolean): void {
  intents.set(el, (intents.get(el) ?? 0) + 1);
  el.innerHTML = '';
  for (const option of options) {
    const b = document.createElement('button');
    b.className = 'chip' + (option.value === selected ? ' on' : '');
    renderChipLabel(b, option); b.title = option.tip ? option.label : option.title ?? option.label;
    if (option.disabled) disableChip(b, option);
    b.addEventListener('click', () => {
      const intent = (intents.get(el) ?? 0) + 1;
      intents.set(el, intent);
      const commit = () => {
        if (current() && visiblePicker(el) && el.contains(b) && intents.get(el) === intent) set(option.value);
      };
      if (option.value === 'tilt') {
        // Keep the user gesture for iOS; do not run the generic chips afterPick before resolution.
        try { void Promise.resolve(ctx.actions.requestTilt()).then(ok => { if (ok) commit(); }).catch(() => {}); }
        catch { /* A failed permission request leaves the previous assignment usable. */ }
      } else commit();
    });
    el.appendChild(b);
  }
}

/** The owner supplies current draft/profile state and rerenders after a committed change. */
export function inputSelectionChips(el: HTMLElement, ctx: DevicePorts & { actions: Pick<UiActions, 'requestTilt'>; query: Pick<SessionQuery, 'tiltDenied'> }, selected: InputSelection,
  set: (value: InputSelection) => void, current: () => boolean = () => true,
  getSelected: () => InputSelection = () => selected): void {
  intents.set(el, (intents.get(el) ?? 0) + 1);
  el.innerHTML = '';
  const effective = effectiveInputs(selected, ctx, ctx.query.tiltDenied);
  for (const option of profileDeviceOptions(ctx, selected[0] ?? effective[0])) {
    const device = option.value as InputDevice;
    const b = document.createElement('button');
    const active = effective.includes(device);
    b.className = 'chip' + (active ? ' on' : ''); renderChipLabel(b, option);
    if (device === 'wasd' || device === 'arrows') {
      // Retain the established 24 × 20 keyboard slot and its 6px text gap.
      const drawing = b.querySelector('.inline-icon');
      drawing?.classList.add('input-keyboard-icon');
      if (drawing?.nextSibling?.textContent === ' ') drawing.nextSibling.textContent = '';
    }
    if (option.title && !option.tip) b.title = option.title;
    if (option.disabled) disableChip(b, option);
    b.setAttribute('aria-pressed', String(active));
    b.addEventListener('click', () => {
      const intent = (intents.get(el) ?? 0) + 1;
      intents.set(el, intent);
      const stillCurrent = () => current() && visiblePicker(el) && el.contains(b) && intents.get(el) === intent;
      if (!stillCurrent()) return;
      // A pad can vanish between render and click; the disabled state alone is not enough.
      if (device === 'gamepad' && !active && (ctx.deviceEnv().gamepads ?? 0) < 1) { b.disabled = true; return; }
      const latest = () => effectiveInputs(getSelected(), ctx, ctx.query.tiltDenied);
      const commit = () => { if (stillCurrent()) set(toggleInput(latest(), device)); };
      if (device === 'tilt' && !latest().includes('tilt')) {
        // Invoke synchronously inside the click: iOS requires the original user gesture.
        try {
          const request = ctx.actions.requestTilt();
          void Promise.resolve(request).then(ok => { if (ok) commit(); }).catch(() => {});
        } catch { /* Keep the previous usable selection when the platform throws. */ }
      } else commit();
    });
    el.appendChild(b);
  }
}
