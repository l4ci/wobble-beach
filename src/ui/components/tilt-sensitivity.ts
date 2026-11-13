import { DEFAULT_TILT_SENSITIVITY } from '../../config/constants';
import type { SessionView, UiActions, UiContext } from '../context';
import { t } from '../../i18n';
import { mountRangeNumber, normalizeRangeNumber } from './range-number';

/** UI values are rounded/clamped; the storage codec deliberately rejects invalid values instead. */
export function normalizeTiltSensitivity(raw: string): number {
  return normalizeRangeNumber(raw, 1, 10, DEFAULT_TILT_SENSITIVITY);
}

/** One device-wide preference, shared by every screen that offers tilt. */
export function mountTiltSensitivity(root: HTMLElement, ctx: Pick<UiContext, 'hasTilt'> & { actions: Pick<UiActions, 'saveSettings'>; session: Pick<SessionView, 'tiltSensitivity'> }): { render(available?: boolean): void } {
  root.className = 'row tilt-sensitivity';
  const control = mountRangeNumber(root, { sliderId: root.id + '-slider', labelId: root.id + '-label', min: 1, max: 10,
    fallback: DEFAULT_TILT_SENSITIVITY,
    onInput(value) { ctx.session.tiltSensitivity = value; ctx.actions.saveSettings(); },
  });
  return { render(available = true) {
    root.hidden = !ctx.hasTilt || !available;
    control.render(ctx.session.tiltSensitivity, t('screens.settings.tiltSensitivity'));
  } };
}
