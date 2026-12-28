import { afterEach, describe, expect, it, vi } from 'vitest';
import { boardCue, cardReward, jumpOffset } from '../../../src/ui/components/award-presenter';
import type { GameAwardView, LevelSegment } from '../../../src/profile/economy';
import { stubDocument } from './fake-dom';

const award = (extra: Partial<GameAwardView> = {}): GameAwardView => ({ name: 'Ann', xp: 40, gold: 0, xpBefore: 0, xpAfter: 40, ...extra });
const ONE: LevelSegment[] = [{ level: 3, from: 0.2, to: 0.6 }];
const UP: LevelSegment[] = [{ level: 3, from: 0.5, to: 1 }, { level: 4, from: 0, to: 0.5 }];

/** #2300: the result board names its biggest reward and sounds it when the bar shows it. */
describe('result board reward sound', () => {
  it('a card announces its biggest reward: item over level-up over gold', () => {
    expect(cardReward(award(), ONE)).toBeNull();
    expect(cardReward(award({ gold: 5 }), ONE)).toBe('gold');
    expect(cardReward(award({ firstWinGold: 20 }), ONE)).toBe('gold');
    expect(cardReward(award({ gold: 5 }), UP)).toBe('levelUp');
    expect(cardReward(award({ gold: 5, levelItems: ['cap:gold'] }), UP)).toBe('item');
  });

  it('gold sounds as the bar lands, a level-up as the number pops', () => {
    expect(boardCue([{ reward: 'gold', segs: ONE }])).toEqual({ reward: 'gold', ms: 500 + 1600 });
    expect(boardCue([{ reward: 'levelUp', segs: UP }])).toEqual({ reward: 'levelUp', ms: 500 + jumpOffset(UP)! * 1600 });
  });

  it('two cards play one sound: the bigger reward, at its earlier moment', () => {
    const early: LevelSegment[] = [{ level: 3, from: 0.9, to: 1 }, { level: 4, from: 0, to: 0.9 }];
    expect(boardCue([{ reward: 'gold', segs: ONE }, { reward: 'levelUp', segs: UP }])?.reward).toBe('levelUp');
    expect(boardCue([{ reward: 'levelUp', segs: UP }, { reward: 'levelUp', segs: early }])?.ms).toBe(500 + jumpOffset(early)! * 1600);
    expect(boardCue([{ reward: null, segs: ONE }, { reward: null, segs: ONE }])).toBeNull();
  });
});

/** Element doubles for `createAwardPresenter`: one card, a cue whose end the test controls, a board that can hide. */
async function mountBoard() {
  vi.resetModules();
  const rewardSound = vi.fn();
  vi.doMock('../../../src/audio/reward-sounds', async importOriginal => ({ ...await importOriginal<object>(), rewardSound }));
  const listeners: Record<string, (e: { repeat?: boolean }) => void> = {};
  stubDocument({ addEventListener: (name: string, fn: (e: { repeat?: boolean }) => void) => { listeners[name] = fn; } });
  let endCue = (): void => {};
  const finish = vi.fn(), state = { visible: true };
  const container = {
    replaceChildren() {}, insertAdjacentHTML() {}, lastElementChild: { querySelector: () => ({ animate() {} }) },
    getClientRects: () => state.visible ? [{}] : [],
    getAnimations: () => [{ playState: 'running', finish }],
    animate: () => ({ finished: new Promise<void>(resolve => { endCue = resolve; }), cancel() {} }),
  };
  const root = { querySelector: () => container, classList: { toggle() {} } } as unknown as HTMLElement;
  const { createAwardPresenter } = await import('../../../src/ui/components/award-presenter');
  const present = createAwardPresenter(root);
  present([award({ gold: 12 }), null], true);
  const cueEnds = async () => { endCue(); await Promise.resolve(); await Promise.resolve(); };
  return { rewardSound, listeners, finish, state, cueEnds };
}

/** Review of #2358: a held key and a hidden board must not sound or skip. */
describe('result board skip and cue', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.doUnmock('../../../src/audio/reward-sounds'); });

  it('a repeated keydown (a key held since the rally) does not skip; a new press does', async () => {
    const b = await mountBoard();
    b.listeners.keydown!({ repeat: true });
    expect(b.finish).not.toHaveBeenCalled();
    b.listeners.keydown!({ repeat: false });
    expect(b.finish).toHaveBeenCalledOnce();
  });

  it('the cue sounds on a shown board', async () => {
    const b = await mountBoard();
    await b.cueEnds();
    expect(b.rewardSound.mock.calls).toEqual([['gold']]);
  });

  it('a board that hid before its cue stays silent', async () => {
    const b = await mountBoard();
    b.state.visible = false;                         // the opponent left the online end screen
    await b.cueEnds();
    expect(b.rewardSound).not.toHaveBeenCalled();
  });
});

/** Item names are late texts (#2947): a board can stand before they are there, after a short connection loss. */
describe('level items on a board that stands before the late texts', () => {
  const LATE = '../../../src/i18n/lang/de/late';
  afterEach(() => { vi.unstubAllGlobals(); vi.doUnmock('../../../src/audio/reward-sounds'); vi.doUnmock(LATE); });

  it.each([['asked for by the board', false], ['already on their way', true]] as const)('shows the name once they arrive, with one sound and one bar: %s', async (_, onTheWay) => {
    vi.resetModules();
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    vi.doMock(LATE, async () => { await held; return vi.importActual(LATE); });
    const rewardSound = vi.fn(), bar = vi.fn(), cue = vi.fn(() => ({ finished: Promise.resolve(), cancel() {} }));
    vi.doMock('../../../src/audio/reward-sounds', async importOriginal => ({ ...await importOriginal<object>(), rewardSound }));
    stubDocument({ addEventListener() {} });
    let lines: { textContent: string }[] = [];
    const container = {
      replaceChildren() { lines = []; }, lastElementChild: { querySelector: () => ({ animate: bar }) },
      insertAdjacentHTML(_: string, html: string) { lines.push(...[...html.matchAll(/levelitem">([^<]*)</g)].map(m => ({ textContent: m[1]! }))); },
      querySelectorAll: () => lines, getClientRects: () => [{}], animate: cue,
    };
    const i18n = await import('../../../src/i18n');
    await i18n.loadLang('de'); i18n.setLang('de');
    const { createAwardPresenter } = await import('../../../src/ui/components/award-presenter');
    const present = createAwardPresenter({ querySelector: () => container, classList: { toggle() {} } } as unknown as HTMLElement);
    const awards = [award({ levelItems: ['headband:gold'] }), null] as const;
    const redraw = vi.fn(() => { present(awards, true); });
    i18n.onLangChange(redraw);
    if (onTheWay) void i18n.loadLateTexts();
    present(awards, true); present(awards, true);
    expect(lines.map(line => line.textContent)).toEqual([expect.stringContaining('headband (gold)')]);
    const bars = bar.mock.calls.length;
    release();
    await vi.waitFor(() => expect(redraw).toHaveBeenCalledOnce());
    expect(lines.map(line => line.textContent)).toEqual([expect.stringContaining('Stirnband (Gold)')]);
    expect([rewardSound.mock.calls.length, cue.mock.calls.length, bar.mock.calls.length]).toEqual([1, 1, bars]);
  });
});
