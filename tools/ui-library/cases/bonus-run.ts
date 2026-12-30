import { FREE_COLORS } from '../../../src/data/colors';
import { RUN_BONUSES, RUN_BONUS_IDS, RUN_CARDS, type RunBonusId } from '../../../src/config/run-bonuses';
import { CAREER_OPPONENTS } from '../../../src/data/career';
import { t, type TextKey } from '../../../src/i18n';
import type { RunRivalView, RunView } from '../../../src/ui/contracts/bonus-run';
import { cardRoot, screenSrc as src } from '../case-setup';
import { serviceModel } from '../net-fixture';
import type { LibraryCase } from '../types';
import { bonusRunPorts } from '../screen-fixture';
import { decl } from './bonus-run.decl';
export { order } from './bonus-run.decl';

const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);
const rivals = (n: number): RunRivalView[] => CAREER_OPPONENTS.slice(0, n).map((o, i) => ({ name: t(o.nameKey), skin: o.skin, color: FREE_COLORS[(i * 2) % FREE_COLORS.length]! }));
const PICKS: readonly RunBonusId[] = ['feet', 'net', 'feet', 'slow', 'boots'];
/** All bonuses that go together but two, and all of them. */
const LATE = RUN_BONUS_IDS.flatMap(id => Array<RunBonusId>(RUN_BONUSES[id].levels.length - (['jump', 'slow', 'net', 'ball'].includes(id) ? 1 : 0)).fill(id));
const ALL: readonly RunBonusId[] = [...LATE, 'jump', 'slow'], NO_CARDS = { gold: 0, xp: 0 };
const VIEWS: Readonly<Record<string, () => RunView>> = {
  start: () => ({ kind: 'start', rivals: rivals(10), best: 6 }),
  cards: () => ({ kind: 'cards', beaten: rivals(6)[5]!.name, score: '5 : 3', next: rivals(7)[6]!.name, offer: ['body', 'dizzy', 'feather'], picks: PICKS }),
  again: () => ({ kind: 'due', again: '3 : 5', open: false, next: rivals(7)[6]!, picks: [...PICKS, 'second'], card: null }),
  next: () => ({ kind: 'due', again: null, open: false, next: rivals(7)[6]!, picks: PICKS, card: null }),
  mixed: () => ({ kind: 'cards', beaten: rivals(6)[5]!.name, score: '5 : 4', next: rivals(7)[6]!.name, offer: ['jump', 'slow', 'gold'], picks: LATE }),
  'only-cards': () => ({ kind: 'cards', beaten: rivals(6)[5]!.name, score: '5 : 4', next: rivals(7)[6]!.name, offer: ['gold', 'xp'], picks: ALL }),
  'next-paid': () => ({ kind: 'due', again: null, open: false, next: rivals(7)[6]!, picks: ALL, card: 'gold' }),
  left: () => ({ kind: 'due', again: null, open: true, next: rivals(7)[6]!, picks: PICKS, card: null }),
  result: () => ({ kind: 'result', best: 11, newBest: true, wins: 8, beaten: rivals(8), last: rivals(9)[8]!, end: 'lost', gold: 42, xp: 104, cards: NO_CARDS, before: 6, score: '3 : 5', picks: [...PICKS, 'body', 'start', 'ball'] }),
  'gave-up': () => ({ kind: 'result', best: 6, newBest: false, wins: 0, beaten: [], last: rivals(1)[0]!, end: 'gaveUp', gold: 1, xp: 3, cards: NO_CARDS, before: 6, score: '1 : 2', picks: [] }),
  stopped: () => ({ kind: 'result', best: 6, newBest: false, wins: 5, beaten: rivals(5), last: rivals(6)[5]!, end: 'stopped', gold: 21, xp: 66, cards: NO_CARDS, before: 6, score: '0 : 0', picks: PICKS }),
  'result-cards': () => ({ kind: 'result', best: 34, newBest: true, wins: 34, beaten: rivals(12), last: rivals(13)[12]!, end: 'lost', gold: 214, xp: 655, cards: { gold: 15, xp: 50 }, before: 29, score: '2 : 5', picks: ALL }),
};
let show: ((state: string) => void) | null = null;
const act = (state: string) => (): void => { if (!show) throw new Error('No Bonus Run fixture is mounted'); show(state); };

const cardCase: LibraryCase = {
  ...decl('bonus-run-card'), title: 'Bonus Run · Card', group: 'Screens', owners: ['m-bonus-run'],
  description: 'The solo run with bonuses (#2976): how it works, three cards after a win, gold and XP cards when bonuses run out (#3093), the next rival, the match played again or left, a match that waits for a connection, a run that went back, the result. View fixture: no match starts.',
  sources: [src('bonus-run.ts', 'mountBonusRun', '#m-bonus-run')], obligations: ['The way through a match is covered by tests/visual/bonus-run.spec.ts.'], capabilities: 'Real screen factory; controlled course of a run.',
  expectations: [
    { state: 'start', selector: '#br-go', text: key('bonusRun.start'), act: act('start') },
    { state: 'cards', selector: '#br-go[aria-disabled]', text: key('bonusRun.tap'), act: act('cards') },
    { state: 'chosen', selector: '.br-card[aria-pressed=true] strong', text: key('bonusRun.name.body'), act: act('chosen') },
    { state: 'mixed', selector: '.br-card[data-bonus=gold] strong', text: key('bonusRun.card.name.gold'), act: act('mixed') },
    { state: 'only-cards', selector: '.br-card[data-bonus=xp] strong', text: key('bonusRun.card.name.xp'), act: act('only-cards') },
    { state: 'next-paid', selector: '.br-from .gold', text: key('screens.go.gold', { n: 5 }), act: act('next-paid') },
    { state: 'next', selector: '#br-go', text: key('bonusRun.fight'), act: act('next') },
    { state: 'again', selector: '#br-go', text: key('bonusRun.playAgain'), act: act('again') },
    { state: 'left', selector: '#br-go', text: key('bonusRun.resume'), act: act('left') },
    { state: 'waits', selector: '#toast.show .toast-item', text: key('bonusRun.waits', { n: 7 }), act: act('waits') },
    { state: 'went-back', selector: '#toast.show .toast-item', text: key('bonusRun.back', { n: 7 }), act: act('went-back') },
    { state: 'result', selector: '.br-wins b', text: () => '8', act: act('result') },
    { state: 'result', selector: '.br-pay .gold', text: key('screens.go.gold', { n: 42 }) },
    { state: 'result-cards', selector: '.br-from .gold', text: key('screens.go.gold', { n: 15 }), act: act('result-cards') },
    { state: 'gave-up', selector: '.br-wins b', text: () => '0', act: act('gave-up') },
    { state: 'stopped', selector: '.br-stop', text: key('bonusRun.ended'), act: act('stopped') },
  ],
  mount: async fixture => {
    const [{ mountBonusRun }, svc] = await Promise.all([import('../../../src/ui/screens/bonus-run'), serviceModel(fixture, { account: 'signed-in', profile: true, board: {} })]);
    let state = 'start';
    svc.ctx.bonusRun = {
      ...bonusRunPorts(fixture),
      course: { view: () => VIEWS[state]!(), start: () => fixture.emit({ name: 'run.start' }), take: id => fixture.emit({ name: 'run.take', value: id }), play: () => fixture.emit({ name: 'run.play' }), match: () => ({ step: 7, picks: PICKS }) },
    };
    const handle = mountBonusRun(cardRoot(), svc.ctx);
    svc.ctx.router.register(handle.def, handle.el);
    show = next => { state = next === 'chosen' ? 'cards' : next === 'waits' || next === 'went-back' ? 'next' : next; handle.open();
      document.querySelectorAll<HTMLElement>('#toast .toast-item').forEach(item => { item.click(); });   // the notice of the state before; a click closes it
      if (next === 'waits') handle.waits(); else if (next === 'went-back') handle.wentBack(7);
      if (next === 'chosen') handle.el.querySelector<HTMLButtonElement>('.br-card')!.click(); };
    show('start');
  },
};

const marksCase: LibraryCase = {
  ...decl('bonus-run-marks'), presentation: 'atom', title: 'Bonus Run · Pictures and marks', group: 'Foundations', owners: ['m-bonus-run'],
  description: 'Each of the 14 bonuses as a card picture and as a round mark, the pictures of the gold and the XP card, the strip beside the court during a match and the list on the pause card (#2976). Blue counts for the player, orange for the rivals, green for both.',
  sources: [{ file: 'src/ui/components/run-marks.ts', symbol: 'marksHtml', selector: '.br-marks' }, { file: 'src/ui/components/bonus-art.ts', symbol: 'bonusPictureSvg', selector: '.br-pic' }], obligations: ['The strip in a match is covered by tests/visual/bonus-run.spec.ts.'], capabilities: 'Real markup and styles.',
  expectations: [
    { state: 'pictures', selector: '.br-mark.you .sr-only', text: key('bonusRun.name.feet'), act: act('pictures') },
    { state: 'strip', selector: '.br-count', text: key('bonusRun.match', { n: 7, points: 5 }), act: act('strip') },
    { state: 'pause-list', selector: '#p-run strong', text: key('bonusRun.name.feet'), act: act('pause-list') },
  ],
  mount: async () => {
    const [{ marksHtml, stripHtml, bonusListHtml }, { bonusPictureSvg }] = await Promise.all([import('../../../src/ui/components/run-marks'), import('../../../src/ui/components/bonus-art'), import('../../../src/styles/screens/bonus-run.css')]);
    const root = document.createElement('div');
    root.style.cssText = 'padding:20px;background:#fff';
    document.body.append(root);
    show = state => {
      root.innerHTML = state === 'strip' ? `<div id="run-strip" style="position:static;max-width:none">${stripHtml(7, PICKS)}</div>`
        : state === 'pause-list' ? `<div id="p-run">${bonusListHtml(7, PICKS)}</div>`
          : `<div id="m-bonus-run">${marksHtml(RUN_BONUS_IDS)}<div style="display:grid;grid-template-columns:repeat(auto-fill,150px);gap:14px;margin-top:20px">${[...RUN_BONUS_IDS, ...RUN_CARDS].map(bonusPictureSvg).join('')}</div></div>`;
    };
    show('pictures');
  },
};
export const catalogCases: LibraryCase[] = [cardCase, marksCase];
