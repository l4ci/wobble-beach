import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAREER_OPPONENTS } from '../../../src/data/career';
import type { PlayTile } from '../../../src/config/play-tiles';
import { MODE_SELECT_DEF } from '../../../src/ui/screens/mode-select';
import { toast } from '../../../src/ui/components/toast';
import { twoPlayerLock } from '../../../src/ui/device-lock';
import { playScreen, SIGNED_IN, SIGNED_OUT, type PlayOptions } from './play-screen-dom';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
vi.mock('../../../src/audio/ui-sounds', () => ({ uiSound: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); });

const PANELS = { online: 'mg-online', solo: 'mg-solo', two: 'mg-local', playtest: 'mg-playtest' } as const;
const panel = (opts: PlayOptions = {}, account = SIGNED_IN) => {
  const t = playScreen(account, { career: true, ...opts });
  const el = t.modes.el as unknown as ReturnType<typeof t.$>;
  return { ...t, el,
    tabs: () => el.querySelectorAll('button[role="tab"]').map(b => [b.getAttribute('data-tab'), b.getAttribute('aria-selected') === 'true'] as const),
    tab: () => el.querySelectorAll('button[role="tab"]').find(b => b.getAttribute('aria-selected') === 'true')?.getAttribute('data-tab'),
    openPanels: () => Object.entries(PANELS).filter(([, id]) => !t.$(id).hidden).map(([tab]) => tab),
    chosen: () => el.querySelectorAll('.on').filter(n => n.classList.contains('modebtn')).map(n => n.id || n.dataset.mode),
    press: (tab: string) => { el.querySelectorAll('button[role="tab"]').find(b => b.getAttribute('data-tab') === tab)!.click(); },
  };
};
const tileOf = (tile: PlayTile) => ({ quick: 'oc-quick', ranked: 'oc-ranked', friend: 'oc-friend', cup: 'oc-cup', '2v2-room': 'oc-team', '2v2': 'mode-team', '2v2-solo': 'mode-team-solo', career: 'mode-career', run: 'mode-run', bot: 'bot', bots: 'bots', '2p': '2p', tournament: 'tournament', 'pt-2v2': 'play-pt-2v2', 'pt-bot': 'play-pt-bot', 'pt-quick': 'play-pt-quick', 'pt-friend': 'play-pt-friend', 'pt-moves': 'play-pt-moves' })[tile];

describe('the PLAY panel (#3084)', () => {
  it('has the tabs Online, Solo and Local, no heading, and one open tab (AC-2)', () => {
    const p = panel();
    expect(p.tabs().map(([id]) => id)).toEqual(['online', 'solo', 'two']);
    expect(p.el.querySelectorAll('h2')).toHaveLength(0);
    for (const tab of ['online', 'two', 'solo']) { p.press(tab); expect([p.tab(), p.openPanels()]).toEqual([tab, [tab]]); }
  });
  it('holds the modes of each tab in the order of the ticket (AC-3)', () => {
    const p = panel(), names = (id: string) => p.$(id).querySelectorAll('.modebtn').map(n => n.id || n.dataset.mode);
    expect([names('mg-online'), names('mg-solo'), names('mg-local')]).toEqual([
      ['oc-quick', 'oc-ranked', 'oc-friend', 'oc-team', 'oc-cup'], ['bot', 'mode-career', 'mode-run', 'mode-team-solo', 'bots'], ['2p', 'mode-team', 'tournament']]);
  });
  it('2v2 on one device opens its set-up, and Back finds the tile (#3000)', () => {
    const p = panel({ last: 'bot' });
    p.press('two');
    p.$('mode-team').click();
    expect(p.router.visible()).toBe('m-team');
    p.router.show('m-sub');
    expect([p.tab(), p.chosen()]).toEqual(['two', ['mode-team']]);
  });
  it('a phone shows one message in place of the Local tiles, until a gamepad or a keyboard is there (#3329)', () => {
    const p = panel({ last: 'bot' });
    const tiles = () => p.$('mg-local').querySelectorAll('.modebtn').map(b => b.hidden);
    const empty = () => [p.$('play-two-empty').hidden, p.$('play-two-empty').querySelector('.play-two-text') !== null];
    Object.assign(p.env, { coarseOnly: true, shortSide: 375 });
    p.modes.render();
    p.press('two');
    expect([tiles(), empty()]).toEqual([[true, true, true], [false, true]]);
    expect(p.modes.select('tournament')).toBe(false);
    expect(vi.mocked(toast)).toHaveBeenLastCalledWith(twoPlayerLock({ coarseOnly: true, shortSide: 375, gamepads: 0 }).reason);
    expect(p.router.visible()).toBe('m-sub');
    for (const device of [{ gamepads: 1 }, { keyboard: true }]) {
      Object.assign(p.env, { gamepads: 0, keyboard: false }, device);
      p.modes.render();
      expect([tiles(), empty()]).toEqual([[false, false, false], [true, false]]);
    }
  });
  it.each<[PlayTile, string, string]>([['2v2', 'solo', 'mode-team-solo'], ['2p', 'solo', 'mode-career'], ['tournament', 'solo', 'mode-career']])(
    'a phone never opens on the Local tab it cannot play: last %s (#3329)', (last, tab, chosen) => {
      const p = panel({ last });
      p.router.show('m-step1');
      Object.assign(p.env, { coarseOnly: true, shortSide: 375 });
      p.modes.render();
      p.router.show('m-sub');
      expect([p.tab(), p.chosen()]).toEqual([tab, [chosen]]);
    });
  it('2v2 in Solo opens the same set-up for one person and three bots, and Back finds its tab (#3000)', () => {
    const p = panel({ last: 'bot' });
    p.press('two'); p.$('mode-team').click(); p.router.show('m-sub');
    p.press('solo');
    p.$('mode-team-solo').click();
    expect([p.router.visible(), p.openTeam.mock.calls]).toEqual(['m-team', [['local'], ['solo']]]);
    p.router.show('m-sub');
    expect([p.tab(), p.chosen()]).toEqual(['solo', ['mode-team-solo']]);
  });
  it('2v2 online opens a room with a code on the status board (#3000)', () => {
    const p = panel({ last: 'bot' });
    p.press('online');
    p.$('oc-team').click();
    expect([p.hostTeam.mock.calls.length, p.router.visible()]).toEqual([1, 'm-online-status']);
    p.router.show('m-sub');
    expect([p.tab(), p.chosen()]).toEqual(['online', ['oc-team']]);
  });
  it('has tags for Ranked place, 2v2 with a friend (#3248) and the next Career opponent, and no other (AC-4)', () => {
    const p = panel({ board: { me: { state: 'listed', row: { rank: 42 } } } });
    const tags = p.el.querySelectorAll('.mode-tag').filter(n => !n.hidden);
    expect(tags.map(n => n.parent!.id)).toEqual(['oc-ranked', 'oc-team', 'mode-career']);
    expect(tags.filter(n => n.parent!.id !== 'oc-team').every(n => n.textContent !== '')).toBe(true);   // 2v2's is a text of the language file
  });
  it.each<[PlayTile, string]>([['quick', 'online'], ['ranked', 'online'], ['friend', 'online'], ['cup', 'online'], ['2v2-room', 'online'], ['2v2', 'two'], ['2v2-solo', 'solo'], ['bot', 'solo'], ['career', 'solo'], ['run', 'solo'], ['bots', 'solo'], ['2p', 'two'], ['tournament', 'two']])('opens on the last played mode: %s (AC-5)', (last, tab) => {
    const p = panel({ last });
    expect([p.tab(), p.openPanels(), p.chosen()]).toEqual([tab, [tab], [tileOf(last)]]);
  });
  it('opens on Solo with Career for a player without a match, and with Vs Bot where the career is hidden (AC-5)', () => {
    expect([panel().tab(), panel().chosen()]).toEqual(['solo', ['mode-career']]);
    expect([panel({ career: false }).tab(), panel({ career: false }).chosen()]).toEqual(['solo', ['bot']]);
  });
  it('a hidden last mode gives its place to the first one of its tab (AC-7)', () => {
    const p = panel({ last: 'ranked' }, null);
    expect([p.tab(), p.chosen()]).toEqual(['online', ['oc-quick']]);
  });
  it('Back from a setup, a search or a lobby opens the same tab and mode (AC-9)', () => {
    const p = panel({ last: 'bot' }), menu = p.el;
    p.press('two');
    menu.querySelector('.modebtn[data-mode="tournament"]')!.click();
    expect(p.router.visible()).toBe('m-tour');
    p.popTo('m-sub');
    expect([p.tab(), p.chosen()]).toEqual(['two', ['tournament']]);
    p.press('online'); p.$('oc-ranked').click(); p.popTo('m-sub');
    expect([p.tab(), p.chosen(), p.doc.activeElement?.id]).toEqual(['online', ['oc-ranked'], 'oc-ranked']);
    p.$('oc-friend').click(); p.popTo('m-sub');
    expect([p.tab(), p.chosen()]).toEqual(['online', ['oc-friend']]);
  });
  it('forgets that when the home screen shows alone, and follows the last match again (AC-5)', () => {
    const p = panel({ last: 'bot' });
    p.press('online'); p.$('oc-ranked').click();
    p.router.show('m-step1');
    p.popTo('m-sub');
    expect([p.tab(), p.chosen()]).toEqual(['solo', ['bot']]);
  });
  it('forgets the tile to return to as well, so the keyboard lands on the yellow mode (#3130)', () => {
    const p = panel({ last: 'career' });
    p.press('online'); p.$('oc-friend').click();
    p.router.show('m-step1');
    p.popTo('m-sub');
    expect((MODE_SELECT_DEF.primary as (root: HTMLElement) => HTMLElement | null)(p.modes.el)?.id).toBe('mode-career');
  });
  it('a return target from elsewhere opens its tab (Again after a failed search)', () => {
    const p = panel({ last: 'bot', reach: 'unreachable' });
    p.router.show('m-step1'); p.modes.returnFocus('oc-retry'); p.popTo('m-sub');
    expect([p.tab(), p.doc.activeElement?.id]).toEqual(['online', 'oc-retry']);
  });
  it('the keyboard lands on the yellow mode, and on a tile of the open tab when that one is in another tab (AC-13)', () => {
    const p = panel({ last: 'run' }), primary = () => (MODE_SELECT_DEF.primary as (root: HTMLElement) => HTMLElement | null)(p.modes.el);
    expect(primary()?.id).toBe('mode-run');
    p.press('two');
    expect(primary()?.dataset.mode).toBe('2p');
  });
  it('the close button and a tap beside the panel close it, a tap on the panel does not (AC-8)', () => {
    const p = panel();
    p.$('m-sub-back').click();
    expect([p.router.visible(), p.home.hidden]).toEqual(['m-step1', false]);
    p.popTo('m-sub');
    p.press('two'); expect(p.router.visible()).toBe('m-sub');
    p.el.press(); p.el.click();
    expect(p.router.visible()).toBe('m-step1');
  });
  it('signed out, Ranked asks for the sign-in as before (AC-7)', () => {
    const p = panel({ last: 'ranked' }, SIGNED_OUT);
    p.$('oc-ranked').click();
    expect(p.signIn).toHaveBeenCalledTimes(1);
  });
});

describe('the Playtest tab of the PLAY panel (#3084)', () => {
  const shown = (p: ReturnType<typeof panel>) => p.$('mg-playtest').querySelectorAll('.modebtn,.movesinfo').filter(n => !n.hidden).map(n => n.id);
  const ALL = ['play-pt-bot', 'play-pt-2v2', 'play-pt-quick', 'play-pt-friend', 'play-pt-moves'];
  it('is the last tab while a playtest runs, with four match cards and the info card below them (#3330)', () => {
    const p = panel({ playtest: { online: true } });
    expect(p.tabs().map(([id]) => id)).toEqual(['online', 'solo', 'two', 'playtest']);
    p.press('playtest');
    expect([p.tab(), p.openPanels(), shown(p)]).toEqual(['playtest', ['playtest'], ALL]);
  });
  it('keeps the info card out of the cards that start a match: never yellow, never played last (#3330)', () => {
    const p = panel({ playtest: { online: true } });
    p.press('playtest');
    p.$('play-pt-moves').click(); p.router.show('m-sub');
    expect([p.tab(), p.$('play-pt-moves').classList.contains('modebtn'), p.chosen().includes('play-pt-moves'), p.session.lastPlayTile]).toEqual(['playtest', false, false, undefined]);
  });
  it('has the two online tiles only when the server pairs playtest players', async () => {
    const p = panel({ playtest: { online: false } });
    p.press('playtest'); await Promise.resolve();
    expect(shown(p)).toEqual(['play-pt-bot', 'play-pt-2v2', 'play-pt-moves']);
  });
  it('asks the server when the tab opens and not before, and shows the online tiles with the answer', async () => {
    const p = panel({ playtest: { online: null } });
    expect(p.playtest!.load).not.toHaveBeenCalled();
    p.press('playtest');
    expect(shown(p)).toEqual(['play-pt-bot', 'play-pt-2v2', 'play-pt-moves']);
    await vi.waitFor(() => { expect(shown(p)).toEqual(ALL); });
    expect(p.playtest!.load).toHaveBeenCalledOnce();
  });
  it('starts what the buttons of the playtest card start, the bot at the level chosen there', () => {
    const p = panel({ playtest: { online: true } }); p.press('playtest');
    for (const id of ALL) p.$(id).click();
    expect(p.playtestCalls).toEqual(['bot 2', 'team 2', 'quick', 'friend']);
    expect(p.openPlaytest).toHaveBeenCalledOnce();
  });
  it('closes the online tiles with their reason while the server cannot be reached', () => {
    const p = panel({ playtest: { online: true }, reach: 'unreachable' }); p.press('playtest');
    expect(['play-pt-quick', 'play-pt-friend', 'play-pt-bot'].map(id => p.$(id).classList.contains('locked'))).toEqual([true, true, false]);
    p.$('play-pt-quick').click(); p.$('play-pt-friend').click();
    expect(p.playtestCalls).toEqual([]);
    expect(p.$('play-pt-quick').title).not.toBe('');
  });
  it('opens on the playtest tile played last, and on Solo once the playtest ended', () => {
    const last = 'pt-friend', running = panel({ playtest: { online: true }, last }), over = panel({ last });
    expect([running.tab(), running.chosen()]).toEqual(['playtest', ['play-pt-friend']]);
    expect([over.tab(), over.chosen()]).toEqual(['solo', ['mode-career']]);
    expect(over.tabs().map(([id]) => id)).toEqual(['online', 'solo', 'two']);
  });
  it('goes to Solo when the playtest ends while its tab is open', () => {
    const p = panel({ playtest: { online: true } }); p.press('playtest'); p.$('play-pt-moves').click();
    p.endPlaytest(); p.modes.render();
    expect([p.tab(), p.openPanels(), p.chosen()]).toEqual(['solo', ['solo'], ['mode-career']]);
  });
});

describe('the flags and the complete career (#3328)', () => {
  it('flags every 2v2 tile Beta and the Bonus Run New (AC-1, AC-2)', () => {
    const p = panel();
    const flags = p.el.querySelectorAll('.mode-flag').map(n => [n.parent!.id, n.getAttribute('data-i18n'), n.hidden]);
    expect(flags).toEqual([['oc-team', 'menu.mode.flagBeta', false], ['mode-run', 'menu.mode.flagNew', false], ['mode-team-solo', 'menu.mode.flagBeta', false], ['mode-team', 'menu.mode.flagBeta', false]]);
  });
  it.each([{ secret: { ran: 1 } }, { secret: {}, runBest: 2 }, { secret: { runwins: 1 } }])('drops New after a first run: %o (AC-2)', stats => {
    const p = panel();
    (p.session.stats as Record<string, unknown>).p1 = stats;
    p.modes.render();
    expect(p.$('mode-run').querySelector('.mode-flag')!.hidden).toBe(true);
  });
  it('puts a complete career last in Solo, once, and back for an unfinished one (AC-3, AC-5)', () => {
    const p = panel(), names = () => p.$('mg-solo').querySelectorAll('.modebtn').map(n => n.id || n.dataset.mode);
    const step = (careerStep: number) => { (p.session.stats as Record<string, unknown>).p1 = { careerStep }; p.modes.render(); p.modes.render(); };
    step(CAREER_OPPONENTS.length);
    expect(names()).toEqual(['bot', 'mode-run', 'mode-team-solo', 'bots', 'mode-career']);
    step(3);
    expect(names()).toEqual(['bot', 'mode-career', 'mode-run', 'mode-team-solo', 'bots']);
  });
});
