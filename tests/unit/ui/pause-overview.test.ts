import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOUCHES_UNLIMITED } from '../../../src/config/constants';
import { COLORS } from '../../../src/data/colors';
import { setLang, t } from '../../../src/i18n';
import { overviewHtml, mountPause, padLossHtml } from '../../../src/ui/screens/pause';
import { stubDocument } from './fake-dom';
import type { GameMode } from '../../../src/config/rules';
import { fakePorts } from './fake-ports';
import type { PausePorts } from '../../../src/ui/screens/pause';

function fixture(mode: GameMode = '2p', purist = false, lost: ReturnType<PausePorts['padClaim']['lost']> = [null, null], pausedFrom = 'play', linkUp = true, giveUpDone = true) {
  const nodes = new Map<string, { hidden?: boolean; textContent: string; innerHTML: string; querySelectorAll(): never[]; addEventListener(event: string, fn: () => void): void; click(): void; focus: ReturnType<typeof vi.fn>; querySelector?(selector: string): unknown }>();
  let markup = '';
  const root = {
    querySelector: () => null,
    insertAdjacentHTML(_where: string, html: string) {
      markup = html;
      // By id, and the parts of the shared give-up confirmation by their data attribute (`[data-om-yes]`).
      for (const [, id, data] of html.matchAll(/\sid="([^"]+)"|\s(data-om-[a-z-]+)/g)) {
        let handler = () => {};
        nodes.set(id ?? `[${data}]`, { textContent: '', innerHTML: '', querySelectorAll: () => [], querySelector: selector => nodes.get(selector) ?? null, focus: vi.fn(),
          addEventListener(_event, fn) { handler = fn; }, click() { handler(); } });
      }
    },
  };
  nodes.set('m-title', { textContent: '', innerHTML: '', querySelectorAll: () => [], focus: vi.fn(), addEventListener() {}, click() {} });
  stubDocument({ getElementById: (id: string) => nodes.get(id) });
  const actions = { resumeGame: vi.fn(), showSettings: vi.fn(), showOwnProfile: vi.fn(), toMainMenu: vi.fn(), giveUp: vi.fn(), online: { leave: vi.fn(), giveUp: vi.fn(() => giveUpDone) } };
  const ctx = fakePorts<PausePorts>({ session: { mode, pausedFrom }, actions, padClaim: { lost: () => lost },
    query: { features: { achievements: !purist }, online: { connectionAlive: linkUp }, phase: 'paused', matchOverview: {
      participants: [{ name: '<Anna & Ben>', color: '#f00', difficulty: null }, { name: 'Long Bot', color: '#00f', difficulty: 2 }],
      maxSets: 5, speedFactor: 1.25, custom: true, customRules: null, pointPlayed: true, points: [7, 5], sets: [0, 0],
    } },
  });
  const screen = mountPause(root as unknown as HTMLElement, ctx);
  return { nodes, markup, screen, ctx, actions };
}
afterEach(() => { vi.unstubAllGlobals(); setLang('de'); });
it('lists Continue first, then the three menu ways, Give up and the close X', () => {
  const f = fixture();
  const order = [...f.markup.matchAll(/<button[^>]*id="([^"]+)"/g)].map(m => m[1]);
  expect(order).toEqual(['p-resume', 'p-settings', 'p-stats', 'p-quests', 'p-main', 'p-who-0', 'p-who-1', 'p-who-back', 'p-close']);
  f.nodes.get('p-settings')!.click();
  expect(f.actions.showSettings).toHaveBeenCalledOnce();
});
it('is a narrow board on the overlay host: own ribbon, the X, a primary Resume, Give up as a quiet link, no footer', () => {
  const f = fixture();
  expect(f.markup).toMatch(/^\s*<div id="m-pause" class="board-host" hidden>\s*<section class="board narrow" role="dialog" aria-labelledby="m-pause-title">/);
  expect(f.markup).toContain('<h1 id="m-pause-title" data-i18n="menu.pause.title" data-fit></h1>');
  expect(f.markup).toMatch(/<button id="p-close" class="pclose" type="button"><span class="x-label" data-i18n="menu.pause.resume"/);
  expect(f.markup).not.toContain('board-foot');
  expect(f.markup).toMatch(/<button id="p-resume" class="btn primary"/);
  expect(f.markup).toMatch(/<button id="p-main" class="pause-quiet"/);
  f.nodes.get('p-close')!.click();
  expect(f.actions.resumeGame).toHaveBeenCalledOnce();
  expect(f.actions.toMainMenu).not.toHaveBeenCalled();
});
it('leaves the shared card ribbon alone: the board carries its own title', () => {
  const f = fixture();
  f.nodes.get('m-title')!.textContent = 'Wobble Beach';
  f.screen.render();
  expect(f.nodes.get('m-title')!.textContent).toBe('Wobble Beach');
});
it('opens the statistics from the entry below Settings, hidden in purist mode', () => {
  const f = fixture();
  f.screen.render();
  expect(f.nodes.get('p-stats')!.hidden).toBe(false);
  f.nodes.get('p-stats')!.click();
  expect(f.actions.showOwnProfile).toHaveBeenCalledExactlyOnceWith('pause');
  const purist = fixture('2p', true);
  purist.screen.render();
  expect(purist.nodes.get('p-stats')!.hidden).toBe(true);
});
it('replaces setup with a read-only semantic overview', () => {
  const f = fixture();
  expect(f.markup).not.toContain('p-setup');
  f.screen.render();
  const html = f.nodes.get('p-overview')!.innerHTML;
  expect(html).toContain('&lt;Anna &amp; Ben&gt;');
  expect(html).toContain('class="pause-score"');
  expect(html).toContain('Best of 5');
  expect(html).toContain('Turbo · bis 10');
  expect(html).toContain('Schwer');
  expect(html).not.toMatch(/<(input|select|button|a)\b/);
});
it('1864 keeps palette fills and uses the default palette for untrusted CSS at the color sink', () => {
  const { ctx } = fixture();
  const view = ctx.query.matchOverview;
  const withColor = (color: string) => overviewHtml({ ...view, participants: [{ ...view.participants[0], color }, view.participants[1]] });
  for (const [fill] of Object.values(COLORS)) expect(withColor(fill)).toContain(`style="--participant-color:${fill}"`);
  for (const color of ['#ff7a1a;display:none', 'url(https://example.test/)', '__proto__', 'red', '']) {
    expect(withColor(color)).toContain('style="--participant-color:#ff7a1a"');
  }
  expect(withColor('#ff7a1a;display:none')).not.toContain('display:none');
});
it.each(['2p', 'bot', 'tournament', 'online'] as const)('%s uses semantic resume/leave actions without hidden setup buttons', mode => {
  const f = fixture(mode);
  f.nodes.get('p-resume')!.click();
  expect(f.actions.resumeGame).toHaveBeenCalledOnce();
  expect(() => f.nodes.get('p-main')!.click()).not.toThrow();
  // A local match is given up and ends with a result (#2410), never a jump to the menu; an online one gives up (#2412), below.
  expect(f.actions.toMainMenu).not.toHaveBeenCalled();
  expect(f.actions.online.leave).not.toHaveBeenCalled();
});

it('a team match (#3000) counts nowhere: Give up asks no question about a loss', () => {
  const f = fixture('bot');
  (f.ctx.query.matchOverview as { team?: boolean }).team = true;
  f.nodes.get('p-main')!.click();
  expect(f.actions.giveUp).toHaveBeenCalledOnce();
});

// #2412: online, Give up ends the match for both players on the online end screen and keeps the link; only after the result Leave closes it.
describe('online give up', () => {
  it('a running match is given up: no leave, no jump to the menu (the end board opens by the match phase)', () => {
    const f = fixture('online');
    f.nodes.get('p-main')!.click();
    expect(f.actions.online.giveUp).toHaveBeenCalledOnce();
    expect(f.actions.online.leave).not.toHaveBeenCalled();
    expect(f.actions.toMainMenu).not.toHaveBeenCalled();
    expect(f.actions.giveUp).not.toHaveBeenCalled();
  });
  it('a match whose court is over leaves as before', () => {
    const f = fixture('online', false, [null, null], 'over');
    f.nodes.get('p-main')!.click();
    expect(f.actions.online.leave).toHaveBeenCalledOnce();
    expect(f.actions.toMainMenu).toHaveBeenCalledOnce();
    expect(f.actions.online.giveUp).not.toHaveBeenCalled();
  });
  it('a dead link (reconnecting) leaves: the button reads Leave and never sends a give-up', () => {
    const f = fixture('online', false, [null, null], 'play', false);
    f.screen.render();
    expect(f.nodes.get('p-main')!.textContent).toBe(t('menu.pause.leave'));
    f.nodes.get('p-main')!.click();
    expect(f.actions.online.giveUp).not.toHaveBeenCalled();
    expect(f.actions.online.leave).toHaveBeenCalledOnce();
    expect(f.actions.toMainMenu).toHaveBeenCalledOnce();
  });
  it('reads Give up while the link is up and Leave over the result', () => {
    const up = fixture('online'); up.screen.render();
    expect(up.nodes.get('p-main')!.textContent).toBe(t('menu.pause.giveUp'));
    const over = fixture('online', false, [null, null], 'over'); over.screen.render();
    expect(over.nodes.get('p-main')!.textContent).toBe(t('menu.pause.leave'));
  });
  it('falls back to leave when the match has already ended and the give-up does nothing', () => {
    const f = fixture('online', false, [null, null], 'play', true, false);
    f.nodes.get('p-main')!.click();
    expect(f.actions.online.giveUp).toHaveBeenCalledOnce();
    expect(f.actions.online.leave).toHaveBeenCalledOnce();
    expect(f.actions.toMainMenu).toHaveBeenCalledOnce();
  });
});

// #2410: Give up ends a local match as a result; a tournament first asks which of its two players gives up.
// Maintainer decision on #2410: before the first played point nothing counts, so Give up is today's leave: the main menu.
describe('give up before the first point', () => {
  const noPoint = (f: ReturnType<typeof fixture>) => { (f.ctx.query.matchOverview as { pointPlayed: boolean }).pointPlayed = false; };
  it.each(['bot', '2p', 'tournament'] as const)('%s: leaves to the main menu, gives up nothing, asks no question', mode => {
    const f = fixture(mode); noPoint(f);
    f.nodes.get('p-main')!.click();
    expect(f.actions.toMainMenu).toHaveBeenCalledOnce();
    expect(f.actions.giveUp).not.toHaveBeenCalled();
    expect(f.nodes.get('p-who')!.hidden).not.toBe(false);
  });
  it('one played point gives up again', () => {
    const f = fixture('2p');
    f.nodes.get('p-main')!.click();
    expect(f.actions.giveUp).toHaveBeenCalledOnce();
    expect(f.actions.toMainMenu).not.toHaveBeenCalled();
  });
});

describe('give up', () => {
  it('2p: one press gives up, with no seat named', () => {
    const f = fixture('2p');
    f.nodes.get('p-main')!.click();
    expect(f.actions.giveUp).toHaveBeenCalledExactlyOnceWith();
    expect(f.actions.toMainMenu).not.toHaveBeenCalled();
  });
  // #2734: a bot match (free, career or weekly event: all run in mode `bot`) asks once, as the match-in-progress card does.
  describe('bot match', () => {
    const asked = () => { const f = fixture('bot'); f.screen.render(); f.nodes.get('p-main')!.click(); return f; };
    const onList = (f: ReturnType<typeof fixture>) => {
      expect(f.nodes.get('p-sure')!.hidden).toBe(true);
      expect(f.nodes.get('p-list')!.hidden).toBe(false);
      expect(f.nodes.get('p-main')!.hidden).toBe(false);
    };
    it('asks first, with the focus on Cancel, and gives up nothing yet', () => {
      const f = asked();
      expect(f.actions.giveUp).not.toHaveBeenCalled();
      expect(f.nodes.get('p-sure')!.hidden).toBe(false);
      expect(f.nodes.get('p-list')!.hidden).toBe(true);
      expect(f.nodes.get('p-main')!.hidden).toBe(true);
      expect(f.nodes.get('[data-om-sure-text]')!.textContent).toBe(t('screens.menu.openMatchSure'));
      expect(f.nodes.get('[data-om-yes]')!.textContent).toBe(t('menu.pause.giveUp'));
      expect(f.nodes.get('[data-om-cancel]')!.focus).toHaveBeenCalledOnce();
    });
    it('confirm gives up once, with no seat named', () => {
      const f = asked();
      f.nodes.get('[data-om-yes]')!.click();
      expect(f.actions.giveUp).toHaveBeenCalledExactlyOnceWith();
      expect(f.actions.toMainMenu).not.toHaveBeenCalled();
      onList(f);
    });
    it.each(['[data-om-cancel]', 'p-close'])('%s (the X is Escape and pad B) returns to the list with the focus on Give up', button => {
      const f = asked();
      f.nodes.get(button)!.click();
      onList(f);
      expect(f.nodes.get('p-main')!.focus).toHaveBeenCalledOnce();
      expect(f.actions.giveUp).not.toHaveBeenCalled();
      expect(f.actions.resumeGame).not.toHaveBeenCalled();
    });
    it('the next pause opens on the list', () => {
      const f = asked();
      f.screen.prepare();
      onList(f);
    });
  });
  it.each(['2p', 'tournament', 'online'] as const)('%s: never opens the bot confirmation', mode => {
    const f = fixture(mode);
    f.screen.render();
    f.nodes.get('p-main')!.click();
    expect(f.nodes.get('p-sure')?.hidden ?? true).toBe(true);
  });
  it('tournament: asks "Wer gibt auf?" with both player names and gives up nothing yet', () => {
    const f = fixture('tournament');
    f.screen.render();
    expect(f.nodes.get('p-who')!.hidden).toBe(true);
    f.nodes.get('p-main')!.click();
    expect(f.actions.giveUp).not.toHaveBeenCalled();
    expect(f.nodes.get('p-who')!.hidden).toBe(false);
    expect(f.nodes.get('p-who-0')!.textContent).toBe('<Anna & Ben>');
    expect(f.nodes.get('p-who-1')!.textContent).toBe('Long Bot');
    expect(f.nodes.get('p-who-0')!.focus).toHaveBeenCalled();
    expect(f.markup).toContain('data-i18n="menu.pause.whoGivesUp"');
  });
  it.each([0, 1] as const)('tournament: the button of seat %i gives that seat up', seat => {
    const f = fixture('tournament');
    f.nodes.get('p-main')!.click();
    f.nodes.get(`p-who-${seat}`)!.click();
    expect(f.actions.giveUp).toHaveBeenCalledExactlyOnceWith(seat);
  });
  it('tournament: Back returns to the pause list and gives up nothing', () => {
    const f = fixture('tournament');
    f.nodes.get('p-main')!.click();
    f.nodes.get('p-who-back')!.click();
    expect(f.nodes.get('p-who')!.hidden).toBe(true);
    expect(f.actions.giveUp).not.toHaveBeenCalled();
    expect(f.nodes.get('p-main')!.focus).toHaveBeenCalled();
  });
  it('tournament: Escape and pad B (a click on the X) step back to the list and do not resume the match', () => {
    const f = fixture('tournament');
    f.nodes.get('p-main')!.click();
    f.nodes.get('p-close')!.click();
    expect(f.nodes.get('p-who')!.hidden).toBe(true);
    expect(f.nodes.get('p-list')!.hidden).toBe(false);
    expect(f.nodes.get('p-main')!.focus).toHaveBeenCalled();
    expect(f.actions.resumeGame).not.toHaveBeenCalled();
    expect(f.actions.giveUp).not.toHaveBeenCalled();
    f.nodes.get('p-close')!.click();   // on the list, the X resumes as before
    expect(f.actions.resumeGame).toHaveBeenCalledOnce();
  });
  it('tournament: a resume that did not use the pause buttons (startMatch) leaves the next pause on the list', () => {
    const f = fixture('tournament');
    f.nodes.get('p-main')!.click();
    expect(f.nodes.get('p-who')!.hidden).toBe(false);
    // Nothing clicked the pause: the match resumed elsewhere. The next opening enters the screen afresh.
    f.screen.prepare();
    f.screen.render();
    expect(f.nodes.get('p-who')!.hidden).toBe(true);
    expect(f.nodes.get('p-list')!.hidden).toBe(false);
    expect(f.nodes.get('p-main')!.hidden).toBe(false);
  });
  it('tournament: resuming closes the question for the next pause', () => {
    const f = fixture('tournament');
    f.nodes.get('p-main')!.click();
    f.nodes.get('p-resume')!.click();
    f.screen.render();
    expect(f.nodes.get('p-who')!.hidden).toBe(true);
  });
  it('after a game over the button still reads Leave and goes to the main menu', () => {
    const f = fixture('bot', false, [null, null], 'over');
    f.screen.render();
    expect(f.nodes.get('p-main')!.textContent).toBe('Verlassen');
    f.nodes.get('p-main')!.click();
    expect(f.actions.toMainMenu).toHaveBeenCalledOnce();
    expect(f.actions.giveUp).not.toHaveBeenCalled();
  });
  it('bot vs bot still ends the game by leaving to the main menu', () => {
    const f = fixture('bots');
    f.nodes.get('p-main')!.click();
    expect(f.actions.toMainMenu).toHaveBeenCalledOnce();
    expect(f.actions.giveUp).not.toHaveBeenCalled();
  });
  it('a match paused with a lost gamepad (#2573) still gives up', () => {
    const f = fixture('2p', false, ['missing', null]);
    f.screen.render();
    f.nodes.get('p-main')!.click();
    expect(f.actions.giveUp).toHaveBeenCalledOnce();
  });
});

it('shows both players with the points of the set being played, and the sets of a longer match (#3259)', () => {
  const view = fixture().ctx.query.matchOverview;
  expect(overviewHtml({ ...view, maxSets: 1 })).toContain('<span class="pause-score">7 : 5</span>');
  setLang('de');
  expect(overviewHtml({ ...view, maxSets: 3, sets: [1, 0] })).toContain('<span class="pause-score">7 : 5<small>Sätze · 1:0</small></span>');
});
it('translates facts each render without changing names or labelling Custom as Turbo', () => {
  const f = fixture();
  setLang('en');
  const html = overviewHtml(f.ctx.query.matchOverview);
  expect(html).toContain('Hard');
  expect(html).toContain('Turbo');
  expect(html).not.toContain('Custom');
  expect(html).toContain('Long Bot');
  setLang('de');
  expect(overviewHtml({ ...f.ctx.query.matchOverview, maxSets: 7 })).toContain('Best of 7');
});

const RULES = { on: true, speed: 1.5, sets: 3, points: 21, deuce: false, gravity: 0.7, ball: 1.6, touches: 1_000, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 };
const rows = (html: string) => [...html.matchAll(/<dt>([^<]*)<\/dt><dd>([\s\S]*?)<\/dd>/g)].map(m => [m[1], m[2].replace(/<[^>]+>/g, '').trim()]);
it('lists every changed custom rule with the setup labels', () => {
  const f = fixture();
  const base = { ...f.ctx.query.matchOverview, speedFactor: 1.5 };
  setLang('en');
  const r = rows(overviewHtml({ ...base, customRules: { ...RULES, touches: 2, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1 } }));
  expect(r).toEqual([['Sets', 'Best of 5'], ['Speed', 'Hyper · 1.5×'], ['Points', 'to 21'], ['Lead', 'Any'], ['Gravity', 'Moon'], ['Ball size', 'Huge'], ['Touches', '2']]);
  setLang('de');
  expect(rows(overviewHtml({ ...base, customRules: { ...RULES, touches: 2, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1 } })).map(x => x[0])).toContain('Berührungen');
});
it('names the standard speeds with the setup preset labels, Turbo included (#2163)', () => {
  const f = fixture();
  setLang('en');
  const speed = (speedFactor: number) => rows(overviewHtml({ ...f.ctx.query.matchOverview, speedFactor, custom: false, customRules: null }))[1];
  expect(speed(1.25)).toEqual(['Speed', 'Turbo · to 10']);
  expect(speed(1)).toEqual(['Speed', 'Normal · to 15']);
  setLang('de');
});
it('shows unlimited touches as infinity', () => {
  const f = fixture();
  setLang('en');
  expect(rows(overviewHtml({ ...f.ctx.query.matchOverview, customRules: { ...RULES, touches: TOUCHES_UNLIMITED, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1 } })).at(-1)).toEqual(['Touches', '∞']);
});
it('adds no row for rules left at their default', () => {
  const f = fixture();
  const base = { ...f.ctx.query.matchOverview, speedFactor: 1 };
  setLang('en');
  expect(rows(overviewHtml({ ...base, customRules: { ...RULES, speed: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1 } })).map(x => x[0])).toEqual(['Sets', 'Speed']);
  expect(rows(overviewHtml({ ...base, custom: false, customRules: null })).map(x => x[0])).toEqual(['Sets', 'Speed']);
});

it('renders approved decorative rule drawings alongside escaped localized text', () => {
  const f = fixture();
  const html = overviewHtml({ ...f.ctx.query.matchOverview, speedFactor: 1.5, customRules: RULES });
  expect((html.match(/class="inline-icon"/g) ?? [])).toHaveLength(3);
  expect(html).toContain('aria-hidden="true"');
  expect(html).not.toMatch(/🚀|🌙|🏀/);
  expect(html).toContain('&lt;Anna &amp; Ben&gt;');
});

describe('pad line (#2573)', () => {
  it('stays hidden while no side lost its pad', () => {
    const f = fixture();
    f.screen.render();
    expect(f.nodes.get('p-pads')!.hidden).toBe(true);
    expect(f.nodes.get('p-pads')!.innerHTML).toBe('');
  });
  it('names each side that lost its pad, with what became of it', () => {
    setLang('en');
    const f = fixture('2p', false, ['unsure', 'back']);
    f.screen.render();
    const pads = f.nodes.get('p-pads')!;
    expect(pads.hidden).toBe(false);
    expect(pads.innerHTML).toBe('<span data-state="unsure">Left: cannot tell which gamepad is back. Check the sides in Settings.</span><span data-state="back">Right: gamepad is back. Resume to play.</span>');
    expect(padLossHtml(['missing', null])).toBe('<span data-state="missing">Left: gamepad lost. Plug it in again or pair it again.</span>');
  });
});
