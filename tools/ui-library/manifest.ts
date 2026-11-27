import type { LibraryCase } from './types';

/** A declared case is an executable example, never a completeness badge for its source owner. */
const groups = import.meta.glob<{ order: number; catalogCases: readonly LibraryCase[] }>(['./cases/*.ts', '!./cases/*.decl.ts'], { eager: true });
export const cases = Object.values(groups).sort((a, b) => a.order - b.order).flatMap(group => group.catalogCases);
export const findCase = (id: string | null) => cases.find(item => item.id === id);

/** This protects only the original tracer set, not exhaustive production source coverage. */
export const requiredTracerCases = [
  'chips-basic', 'chips-locked', 'chips-colors', 'help-tip', 'help-tip-upward',
  'settings-default', 'settings-tilt-permission', 'settings-paused-participants', 'canvas-hud',
] as const;
export function assertTracerCases(entries: readonly { id: string }[]): void {
  const missing = requiredTracerCases.filter(id => !entries.some(entry => entry.id === id));
  if (missing.length) throw new Error(`Missing tracer cases: ${missing.join(', ')}`);
}
