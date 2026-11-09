import { DEFAULT_TILT_SENSITIVITY } from '../../config/constants';
import type { SessionView, UiActions, UiContext } from '../context';
import { t } from '../../i18n';

/** UI values are rounded/clamped; the storage codec deliberately rejects invalid values instead. */
export function normalizeTiltSensitivity(raw: string): number {
  const value = raw.trim() === '' ? NaN : Number(raw);
  return Number.isFinite(value) ? Math.max(1, Math.min(10, Math.round(value))) : DEFAULT_TILT_SENSITIVITY;
}

/** One device-wide preference, shared by every screen that offers tilt. */
export function mountTiltSensitivity(root: HTMLElement, ctx: Pick<UiContext, 'hasTilt'> & { actions: Pick<UiActions, 'saveSettings'>; session: Pick<SessionView, 'tiltSensitivity'> }): { render(available?: boolean): void } {
  const label = document.createElement('label');
  label.className = 'rl'; label.id = root.id + '-label';
  const slider = document.createElement('input');
  slider.type = 'range'; slider.min = '1'; slider.max = '10'; slider.step = '1';
  slider.id = root.id + '-slider'; label.htmlFor = slider.id;
  const number = document.createElement('input');
  number.type = 'number'; number.min = '1'; number.max = '10'; number.step = '1';
  for (const control of [slider, number]) {
    control.setAttribute('aria-labelledby', label.id);
    const update = () => {
      ctx.session.tiltSensitivity = normalizeTiltSensitivity(control.value);
      slider.value = number.value = String(ctx.session.tiltSensitivity);
      ctx.actions.saveSettings();
    };
    control.addEventListener('input', update);
    control.addEventListener('change', update);
  }
  root.className = 'row tilt-sensitivity';
  root.replaceChildren(label, slider, number);
  return { render(available = true) {
    root.hidden = !ctx.hasTilt || !available;
    label.textContent = t('screens.settings.tiltSensitivity');
    slider.value = number.value = String(ctx.session.tiltSensitivity);
  } };
}
