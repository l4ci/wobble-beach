import { caseDeclaration } from '../case-declaration.ts';

/** Career ladder (#1725): the plain list of the tracer; the beach board and the play-screen entry follow in its own task. */
export const order = 26;
const STATES = ['fresh', 'mid-league', 'league-complete', 'complete'] as const;
export const caseDecls = STATES.map(state => ({ id: `career-${state}`, states: [state] }));
export const decl = caseDeclaration(caseDecls);
const all = { states: [...STATES], cases: caseDecls.map(c => c.id) };
export const obligations = [
  { key: 'src/ui/screens/career.ts#ui-module', family: 'career screen module', ...all },
  { key: 'src/ui/components/figure-canvases.ts#ui-module', family: 'dressed figures of the career list', ...all },
  // The router entry sits in defs.ts: the screen loads when first opened (#2089).
  { key: 'src/ui/screens/defs.ts#screen:m-career', family: 'career screen', ...all },
  { key: 'src/ui/screens/career.ts#control:button.btn', family: 'career Play / Play again button', ...all },
  ...['rookie', 'pro', 'star', 'legend'].map(id => ({ key: `src/data/career.ts#registry:CAREER.${id}`, family: 'career league', ...all })),
];
