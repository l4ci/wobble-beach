import { t } from '../../../src/i18n';
import { CAREER, CAREER_LENGTH } from '../../../src/data/career';
import { careerRuleInputs } from '../../../src/profile/career';
import { ruleChanges } from '../../../src/ui/components/rule-pills';
import { caseDecls, decl } from './career.decl';
export { order } from './career.decl';
import type { LibraryCase } from '../types';
import { screenModel } from '../screen-fixture';

/** The step of each state: a fresh career, the middle of league 2, league 1 done, every opponent beaten. */
const STEP: Readonly<Record<string, number>> = { fresh: 0, 'mid-league': 7, 'league-complete': 5, complete: CAREER_LENGTH };
const ladder = CAREER.flatMap(l => l.opponents);
const nameOf = (i: number) => () => t(ladder[i].nameKey);
/** A boss's rule line in the rule pills' words (#1823). */
const rulesOf = (i: number) => () => ruleChanges(careerRuleInputs(ladder[i])).map(p => p.label).join(' · ');

export const catalogCases: LibraryCase[] = caseDecls.map(({ id, states: [state] }) => {
  const step = STEP[state];
  return {
    ...decl(id), title: `Career · ${state}`, group: 'Screens',
    description: 'Production career screen (#1725) on the menu card at a fixed step of the fixture profile: four leagues of five, each opponent with its look, name, level and state; bosses carry a Boss pill and name their rules; the next opponent is the sun row with Play, a beaten one offers Play again; a finished league is marked done, the complete career shows its closing line. The start is emitted as an event.',
    sources: [{ file: 'src/ui/screens/career.ts', symbol: 'mountCareer / careerHtml', selector: '#m-career' }, { file: 'src/data/career.ts', symbol: 'CAREER' }],
    owners: ['m-career'],
    capabilities: 'Real career screen and progress rule; the start port is a fixture event.',
    expectations: [
      { state, selector: '#m-career .career-league[data-league="rookie"] h3', text: () => t('screens.career.league.rookie') },
      { state, selector: `#m-career .career-opp[data-opponent="${ladder[0].id}"] b`, text: nameOf(0) },
      { state, selector: `#m-career .career-opp[data-opponent="${ladder[0].id}"] > canvas.career-look[data-thumb="${ladder[0].skin.parts[0]}"]:first-child` },
      { state, selector: `#m-career .career-league[data-league="rookie"] .career-opp[data-boss]:last-child .career-boss`, text: () => t('screens.career.boss') },
      { state, selector: `#m-career .career-opp[data-opponent="${ladder[4].id}"] .career-rules`, text: rulesOf(4) },
      ...(state === 'fresh' ? [] : [{ state, selector: '#m-career .career-league[data-league="rookie"][data-done] h3', text: () => t('screens.career.league.rookie') }]),
      ...(step < CAREER_LENGTH
        ? [{ state, selector: `#m-career .career-opp[data-state="next"][data-opponent="${ladder[step].id}"] button.btn.primary[data-career]`, text: () => t('screens.career.play') }]
        : [{ state, selector: '#m-career .career-done', text: () => t('screens.career.complete'), absent: '#m-career .career-opp[data-state="next"]' }]),
      ...(step > 0 ? [{ state, selector: `#m-career .career-opp[data-state="beaten"][data-opponent="${ladder[0].id}"] button[data-career]`, text: () => t('screens.career.replay') }] : []),
      ...(step < CAREER_LENGTH - 1 ? [{ state, selector: `#m-career .career-opp[data-state="locked"][data-opponent="${ladder[CAREER_LENGTH - 1].id}"]`, absent: `#m-career .career-opp[data-state="locked"] button` }] : []),
    ],
    async mount(fixture) {
      const [{ mountCareer }, model] = await Promise.all([import('../../../src/ui/screens/career'), screenModel(fixture, { profile: true })]);
      const p = model.ctx.session.profile!;
      model.ctx.session.stats[p.id] = { ...model.ctx.session.stats[p.id]!, ...(step ? { careerStep: step } : {}) };
      model.ctx.career = { start: opponentId => fixture.emit({ name: 'career.start', value: opponentId }), open: () => fixture.emit({ name: 'career.open', value: null }) };
      const handle = mountCareer(document.getElementById('cardwrap')!, model.ctx);
      model.ctx.router.register(handle.def, handle.el);
      handle.open();
    },
  };
});
