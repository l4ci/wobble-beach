import { caseDeclaration } from '../case-declaration.ts';
export const order = 24;
export const caseDecls = [
  ...['home', 'play'].flatMap(screen => ['active', 'open', 'inactive', 'purist'].map(state => ({ id: `weekend-bonus-${screen}-${state}`, states: [state] }))),
  ...['with', 'without', 'purist'].map(state => ({ id: `weekend-bonus-summary-${state}`, states: [state] })),
];
export const decl = caseDeclaration(caseDecls);
export const obligations = [{
  key: 'src/ui/components/weekend-bonus.ts#ui-module', family: 'UTC Weekend Bonus badge and details popup',
  states: ['active', 'open', 'inactive', 'purist'], cases: caseDecls.filter(c => !c.id.includes('summary')).map(c => c.id),
}, {
  key: 'src/ui/components/weekend-bonus.ts#control:create:button@render', family: 'Weekend Bonus badge that opens the details popup',
  states: ['active', 'open'], cases: caseDecls.filter(c => /-(active|open)$/.test(c.id) && !c.id.includes('summary')).map(c => c.id),
}];
