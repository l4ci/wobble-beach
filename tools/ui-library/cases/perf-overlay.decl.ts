import { caseDeclaration, kase } from '../case-declaration.ts';
import { U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';

export const order = 117;
export const caseDecls = [
  kase('perf-overlay', 'good-same-network', 'direct', 'medium-internet', 'poor-relay', 'unknown', 'measuring', 'waiting', 'frames-only', 'low-frame-rate'),
  kase('perf-history', 'good', 'dropout', 'low-frame-rate', 'stood-still', 'closed', 'none'),
];
export const decl = caseDeclaration(caseDecls);

/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${U}perf-overlay.ts`, 'ui-module', 'performance overlay and last online match', ['good-same-network', 'direct', 'medium-internet', 'poor-relay', 'unknown', 'frames-only', 'good', 'dropout', 'low-frame-rate'], ['perf-overlay', 'perf-history']),
  at(`${U}perf-overlay.ts`, 'control:create:button@draw', 'way to the last online match', ['closed', 'none'], ['perf-history']),
];
