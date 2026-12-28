import { caseDeclaration } from '../case-declaration.ts';
export const order = 24;
export const caseDecls = [
  { id: 'weekend-medal', states: ['home', 'play', 'reduced-motion'] },
  { id: 'time-left', states: ['days', 'hours', 'minutes'] },
  ...['home', 'play'].flatMap(screen => ['active', 'open', 'inactive', 'purist'].map(state => ({ id: `weekend-bonus-${screen}-${state}`, states: [state] }))),
  ...['with', 'without', 'purist'].map(state => ({ id: `weekend-bonus-summary-${state}`, states: [state] })),
];
export const decl = caseDeclaration(caseDecls);
const screens = (pattern: RegExp) => caseDecls.filter(c => pattern.test(c.id)).map(c => c.id);
export const obligations = [{
  key: 'src/ui/components/weekend-bonus.ts#ui-module', family: 'UTC Weekend Bonus: when the medal shows',
  states: ['active', 'open', 'inactive', 'purist'], cases: screens(/-(home|play)-/),
}, {
  key: 'src/ui/components/weekend-medal.ts#ui-module', family: 'Weekend medal and details popup',
  states: ['home', 'play', 'reduced-motion', 'active', 'open'], cases: ['weekend-medal', ...screens(/-(home|play)-(active|open)$/)],
}, {
  key: 'src/ui/components/weekend-medal.ts#control:create:button@render', family: 'Weekend medal that opens the details popup',
  states: ['home', 'play', 'active', 'open'], cases: ['weekend-medal', ...screens(/-(home|play)-(active|open)$/)],
}];
