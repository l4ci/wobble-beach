import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../../src/i18n';
import type { BonusRunCourse, RunView } from '../../../src/ui/contracts/bonus-run';
import { mountBonusRun, type BonusRunScreenPorts } from '../../../src/ui/screens/bonus-run';
import { stubDom } from '../../support/dom-stub';

vi.mock('../../../src/ui/components/figure-canvases', () => ({ drawFigures: () => ({ disconnect() {} }) }));

const CARDS: RunView = { kind: 'cards', beaten: 'Kai', score: '5 : 1', next: 'Rex', offer: ['feet', 'body', 'net'], picks: [] };
const DUE: RunView = { kind: 'due', again: null, next: { name: 'Rex', skin: { id: 'bumps', parts: [] }, color: 'Rot' }, picks: ['feet'] };

/** The mounted screen over a course whose view the test sets; no match ever starts, as when its outfits fail to load. */
function mount() {
  const d = stubDom();
  let view: RunView = CARDS;
  const course = { view: () => view, take: vi.fn(() => { view = DUE; }), play: vi.fn(), start: vi.fn(), match: () => ({ step: 2, picks: ['feet'] }), left: () => false } as unknown as BonusRunCourse;
  Object.assign(d.get('m-bonus-run'), { querySelector: (s: string) => d.get(s.replace(/^[.#]/, '')) });
  Object.assign(d.get('p-run'), { remove: vi.fn() });
  const ctx = { router: { show() { d.get('m-bonus-run').hidden = false; } }, home: { to() {} }, query: { features: { skins: true } }, bonusRun: { load: async () => {}, course, playing: () => false } } as unknown as BonusRunScreenPorts;
  return { d, course, screen: mountBonusRun(d.root, ctx) };
}

describe('the Bonus Run screen (#2976)', () => {
  beforeEach(() => setLang('en'));
  afterEach(() => vi.unstubAllGlobals());

  it('shows the due match after a choice whose match could not start', () => {
    const { d, course, screen } = mount();
    screen.open();
    d.get('br-body').fire('click', { target: { closest: () => ({ dataset: { bonus: 'feet' } }) } });
    d.get('br-go').fire('click');
    expect(course.take).toHaveBeenCalledExactlyOnceWith('feet');
    expect(d.get('m-bonus-run').dataset.view).toBe('due');
    d.get('br-go').fire('click');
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
});
