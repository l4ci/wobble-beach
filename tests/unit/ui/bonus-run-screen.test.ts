import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../../src/i18n';
import type { BonusRunCourse, RunView } from '../../../src/ui/contracts/bonus-run';
import { toast } from '../../../src/ui/components/toast';
import { mountBonusRun, type BonusRunScreenPorts } from '../../../src/ui/screens/bonus-run';
import { stubDom } from '../../support/dom-stub';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
vi.mock('../../../src/ui/components/figure-canvases', () => ({ drawFigures: () => ({ disconnect() {} }) }));

const CARDS: RunView = { kind: 'cards', beaten: 'Kai', score: '5 : 1', next: 'Rex', offer: ['feet', 'body', 'net'], picks: [] };
const DUE: RunView = { kind: 'due', again: null, open: false, next: { name: 'Rex', skin: { id: 'bumps', parts: [] }, color: 'Rot' }, picks: ['feet'], card: null };

/** The mounted screen over a course whose view the test sets; no match ever starts, as when its outfits fail to load. */
function mount() {
  const d = stubDom();
  let view: RunView = CARDS;
  const course = { view: () => view, take: vi.fn(() => { view = DUE; }), play: vi.fn(), start: vi.fn(), match: () => ({ step: 2, picks: ['feet'] }) } as unknown as BonusRunCourse;
  Object.assign(d.get('m-bonus-run'), { querySelector: (s: string) => d.get(s.replace(/^[.#]/, '')) });
  Object.assign(d.get('p-run'), { remove: vi.fn() });
  const ctx = { router: { show() { d.get('m-bonus-run').hidden = false; } }, home: { to() {} }, query: { features: { skins: true } }, bonusRun: { load: async () => {}, course, playing: () => false } } as unknown as BonusRunScreenPorts;
  return { d, course, show: (v: RunView) => { view = v; }, screen: mountBonusRun(d.root, ctx) };
}

describe('the Bonus Run screen (#2976)', () => {
  beforeEach(() => setLang('en'));
  afterEach(() => vi.unstubAllGlobals());

  it('says from which match a run goes on that the server has not confirmed (#3118)', () => {
    const { d, screen, show } = mount();
    show(DUE); screen.wentBack(2);
    expect(toast).toHaveBeenCalledExactlyOnceWith('Some matches did not reach the server. Your run goes on from match 2.');
    expect(d.get('br-go').textContent).toBe('Fight');
    screen.wentBack(null);
    expect(toast).toHaveBeenCalledOnce();
  });
  it('says that the next match needs a connection and where the run waits (#3118)', () => {
    vi.mocked(toast).mockClear();
    const { d, screen, show } = mount();
    show(DUE); screen.waits();
    expect(toast).toHaveBeenCalledExactlyOnceWith('You need a connection to go on. Your run waits at match 2.');
    expect([d.get('m-bonus-run').hidden, d.get('br-go').textContent]).toEqual([false, 'Fight']);
  });

  it.each([['the next rival', {}, 'Fight'], ['the Second Chance', { again: '3 : 5' }, 'Play again'], ['a match that is open', { open: true }, 'Continue'], ['an open match of the Second Chance', { again: '3 : 5', open: true }, 'Continue']])('names the button of %s (#3092)', (_name, view, label) => {
    const { d, screen, show } = mount();
    show({ ...DUE, ...view });
    screen.open();
    expect(d.get('br-go').textContent).toBe(label);
  });
  it('opens on the next rival after a match and starts nothing by itself (#3092)', () => {
    const { d, course, screen, show } = mount();
    show(DUE);
    screen.left();
    expect(d.get('m-bonus-run').dataset.view).toBe('due');
    expect(course.play).not.toHaveBeenCalled();
  });
  it('spends a held key and the second press of a double click after the card is taken (#3092)', () => {
    const { d, course, screen } = mount(), key = (over: object) => { const e = { key: 'Enter', repeat: false, preventDefault: vi.fn(), ...over }; d.get('br-go').fire('keydown', e); return e.preventDefault; };
    screen.open();
    d.get('br-body').fire('click', { target: { closest: () => ({ dataset: { bonus: 'feet' } }) } });
    d.get('br-go').fire('click', { detail: 1 });
    d.get('br-go').fire('click', { detail: 2 });
    expect(course.play).not.toHaveBeenCalled();
    expect(key({ repeat: true })).toHaveBeenCalled();
    expect(key({ repeat: true, key: ' ' })).toHaveBeenCalled();
    expect(key({ repeat: true, key: 'Tab' })).not.toHaveBeenCalled();
    expect(key({})).not.toHaveBeenCalled();
    d.get('br-go').fire('click', { detail: 1 });
    expect(course.play).toHaveBeenCalledOnce();
  });
  it('shows the next rival after the choice and starts its match with a second press', () => {
    const { d, course, screen } = mount();
    screen.open();
    d.get('br-body').fire('click', { target: { closest: () => ({ dataset: { bonus: 'feet' } }) } });
    d.get('br-go').fire('click', { detail: 0 });
    expect(course.take).toHaveBeenCalledExactlyOnceWith('feet');
    expect(d.get('m-bonus-run').dataset.view).toBe('due');
    d.get('br-go').fire('click', { detail: 0 });
    expect(course.play).toHaveBeenCalledOnce();
  });
  it('takes the strip and the bonus list away when an online match replaces the match of the run', () => {
    const { d, screen } = mount();
    screen.started();
    expect(d.get('run-strip').hidden).toBe(false);
    vi.mocked((d.get('p-run') as unknown as { remove(): void }).remove).mockClear();
    screen.interrupted();
    expect(d.get('run-strip').hidden).toBe(true);
    expect((d.get('p-run') as unknown as { remove(): void }).remove).toHaveBeenCalled();
  });
  it('#3093 shows what a gold and an XP card pay before one is taken, and hands the chosen one over', () => {
    const { d, course, screen, show } = mount(), body = () => d.get('br-body').innerHTML;
    show({ ...CARDS, offer: ['feet', 'gold', 'xp'] }); screen.open();
    expect(body()).toContain('5 gold with the next match, won or lost.');
    expect(body()).toContain('25 XP with the next match, won or lost.');
    d.get('br-body').fire('click', { target: { closest: () => ({ dataset: { bonus: 'gold' } }) } });
    expect(d.get('br-go').textContent).toBe('Take: Gold');
    d.get('br-go').fire('click', { detail: 1 });
    expect(course.take).toHaveBeenCalledExactlyOnceWith('gold');
  });
  it('#3093 names the card before the match that pays it, and the sum of all cards on the result', () => {
    const { d, screen, show } = mount(), line = () => /br-from">(.*?)<\/p>/.exec(d.get('br-body').innerHTML)?.[1]?.replace(/<[^>]*>/g, '');
    const over: RunView = { kind: 'result', wins: 31, beaten: [], last: DUE.kind === 'due' ? DUE.next : null!, end: 'lost', gold: 90, xp: 300, cards: { gold: 10, xp: 25 }, before: 0, best: 31, newBest: true, score: '2 : 5', picks: [] };
    show({ ...DUE, card: 'xp' } as RunView); screen.open();
    expect(line()).toBe('Your card pays with this match: +25 XP');
    show(over); screen.render();
    expect(line()).toBe('From cards: +25 XP +10 gold');
    show({ ...over, cards: { gold: 0, xp: 0 } }); screen.render();
    expect(line()).toBeUndefined();
  });
});
