import { caseDeclaration, kase } from '../case-declaration.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 22;
export const LINE_STATES = ['one-series', 'several-series', 'toggles', 'gaps', 'one-point', 'all-zero', 'empty', 'unavailable', 'long-labels', 'phone', 'readout', 'formatted-values', 'formatted-empty', 'locale-en'] as const;
export const PIE_STATES = ['data', 'one-slice', 'all-zero', 'unavailable', 'long-labels', 'phone', 'locale-en'] as const;
export const caseDecls = [
  kase('line-chart', ...LINE_STATES),
  kase('pie-chart', ...PIE_STATES),
];
export const decl = caseDeclaration(caseDecls);

const LINE = 'src/ui/components/line-chart.ts';
const at = (file: string, id: string, family: string, states: readonly string[], cases: readonly string[]): Obligation =>
  ({ key: `${file}#${id}`, family, states, cases });
/** Admin charts (#1633): the two chart components the admin screen draws its per-day and share figures with. */
export const obligations: readonly Obligation[] = [
  at('src/ui/components/line-chart.ts', 'ui-module', 'line chart', LINE_STATES, ['line-chart']),
  at('src/ui/components/pie-chart.ts', 'ui-module', 'pie chart', PIE_STATES, ['pie-chart']),
  at(LINE, 'control:button.chart-legend-btn', 'legend toggle', ['toggles'], ['line-chart']),
  ...(['circle', 'square'] as const).map(m => at(LINE, `state:ChartMarker.${m}`, 'series marker', ['several-series'], ['line-chart'])),
  ...(['triangle', 'diamond', 'cross'] as const).map(m => at(LINE, `state:ChartMarker.${m}`, 'series marker', ['toggles'], ['line-chart'])),
  ...(['blue', 'orange'] as const).map(s => at(LINE, `registry:CHART_STYLES.${s}`, 'series look', ['several-series'], ['line-chart'])),
  ...(['ink', 'green', 'purple', 'amber', 'pink', 'sky'] as const).map(s => at(LINE, `registry:CHART_STYLES.${s}`, 'series look', ['toggles'], ['line-chart'])),
  at('src/ui/screens/admin.ts', 'control:button#admin-rooms-switch', 'chart or table switch', ['rooms-chart', 'rooms-table'], ['admin-system']),
];
