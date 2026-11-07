import { controls } from './cases/controls';
import { menu } from './cases/menu';
import { canvas } from './cases/canvas';
import { foundations } from './cases/foundations';
import { feedback } from './cases/feedback';

/** A declared case is an executable example, never a completeness badge for its source owner. */
export const cases = [...foundations, ...controls, ...feedback, ...menu, ...canvas];
export const findCase = (id: string | null) => cases.find(item => item.id === id);

/** This protects only the approved T1 tracer, not exhaustive production source coverage. */
export const requiredTracerCases = [
  'chips-basic', 'chips-locked', 'chips-colors', 'help-tip', 'help-tip-upward',
  'settings-default', 'settings-tilt-permission', 'settings-paused-participants', 'canvas-hud',
] as const;
export function assertTracerCases(entries: readonly { id: string }[]): void {
  const missing = requiredTracerCases.filter(id => !entries.some(entry => entry.id === id));
  if (missing.length) throw new Error(`Missing tracer cases: ${missing.join(', ')}`);
}
