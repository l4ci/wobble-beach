import type { Device } from '../storage/types';
import type { UiContext } from './context';

/** Eingabegeräte, die ein Turnierspieler auf diesem Gerät wählen kann (Zeiger-Fähigkeiten des Browsers). */
export function devListTour(ctx: Pick<UiContext, 'hasFine' | 'hasCoarse'>): Device[] {
  const o: Device[] = []; if (ctx.hasFine) o.push('mouse', 'wasd', 'arrows'); if (ctx.hasCoarse) o.push('touch'); return o.length ? o : ['touch'];
}

/** Wählbar im Spielplan: wie `devListTour`, plus „Neigung“ wo der Sensor existiert (die Auto-Vergabe rotiert nur über Maus/Tastatur/Touch). */
export function tourDeviceChoices(ctx: Pick<UiContext, 'hasFine' | 'hasCoarse' | 'hasTilt'>): Device[] {
  const l = devListTour(ctx); return ctx.hasTilt ? [...l, 'tilt'] : l;
}
