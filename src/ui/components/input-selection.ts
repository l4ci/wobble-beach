import type { UiContext } from '../context';
import { profileDeviceOptions } from './device-options';
import { effectiveInputs, toggleInput, type InputSelection, type InputDevice } from '../../profile/input-selection';

// A render or any later click invalidates the previous permission request for this picker.
const intents = new WeakMap<HTMLElement, number>();

/** The owner supplies current draft/profile state and rerenders after a committed change. */
export function inputSelectionChips(el: HTMLElement, ctx: UiContext, selected: InputSelection,
  set: (value: InputSelection) => void, current: () => boolean = () => true,
  getSelected: () => InputSelection = () => selected): void {
  intents.set(el, (intents.get(el) ?? 0) + 1);
  el.innerHTML = '';
  const effective = effectiveInputs(selected, ctx, ctx.query.tiltDenied);
  for (const option of profileDeviceOptions(ctx)) {
    const device = option.value as InputDevice;
    const b = document.createElement('button');
    const active = effective.includes(device);
    b.className = 'chip' + (active ? ' on' : ''); b.textContent = option.label;
    b.setAttribute('aria-pressed', String(active));
    b.addEventListener('click', () => {
      const intent = (intents.get(el) ?? 0) + 1;
      intents.set(el, intent);
      const stillCurrent = () => current() && el.contains(b) && intents.get(el) === intent;
      if (!stillCurrent()) return;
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
