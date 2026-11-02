import type { UiContext } from '../context';
import { profileDeviceOptions } from './device-options';
import { effectiveInputs, toggleInput, type InputSelection, type InputDevice } from '../../profile/input-selection';

/** A multi-select picker. Permission is requested in the click, and only a still-current intent may commit it. */
export function inputSelectionChips(el: HTMLElement, ctx: UiContext, selected: InputSelection,
  set: (value: InputSelection) => void, current: () => boolean = () => true): void {
  el.innerHTML = '';
  const effective = effectiveInputs(selected, ctx, ctx.query.tiltDenied);
  for (const option of profileDeviceOptions(ctx)) {
    const device = option.value as InputDevice;
    const b = document.createElement('button');
    const active = effective.includes(device);
    b.className = 'chip' + (active ? ' on' : ''); b.textContent = option.label;
    b.setAttribute('aria-pressed', String(active));
    b.addEventListener('click', () => {
      // Re-render invalidates an outstanding intent even when the player reselects Touch.
      const commit = () => {
        if (!current() || !el.contains(b)) return;
        set(toggleInput(effective, device));
        inputSelectionChips(el, ctx, ctx.query.inputSelection(), set, current);
      };
      if (device === 'tilt' && !active) {
        const request = ctx.actions.requestTilt();
        void Promise.resolve(request).then(ok => { if (ok) commit(); }).catch(() => {});
      } else commit();
    });
    el.appendChild(b);
  }
}
