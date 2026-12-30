import { afterEach, describe, expect, it, vi } from 'vitest';
import { playScreen, SIGNED_IN, type Node } from './play-screen-dom';

afterEach(() => { vi.unstubAllGlobals(); });

const ids = (nodes: Node[]) => nodes.map(n => n.id || n.dataset.mode || n.className);
const rootOf = (screen: ReturnType<typeof playScreen>) => screen.modes.el as unknown as Node;

describe('the PLAY panel in Tab order (#1439, #3084)', () => {
  it('Back, the tabs, then the tiles of the open tab', () => {
    const root = rootOf(playScreen(SIGNED_IN, { last: 'quick' }));
    const focusable = root.querySelectorAll('button').filter(b => !b.closest('[hidden], [inert]') && b.getAttribute('aria-hidden') !== 'true');
    expect(ids(focusable)).toEqual(['m-sub-back', 'play-tab-online', 'play-tab-solo', 'play-tab-two', 'oc-quick', 'oc-ranked', 'oc-friend', 'oc-team', 'oc-cup']);
  });
  it('each tab names its panel', () => {
    const p = playScreen(SIGNED_IN);
    for (const [tab, panel] of [['online', 'mg-online'], ['solo', 'mg-solo'], ['two', 'mg-local']]) {
      expect([p.$(`play-tab-${tab}`).getAttribute('aria-controls'), p.$(panel).getAttribute('role'), p.$(panel).getAttribute('aria-labelledby')]).toEqual([panel, 'tabpanel', `play-tab-${tab}`]);
    }
  });

  // #2309: one Back control on every menu screen. The panel uses the card screens' close X, with the same id and label key.
  it('Back is the shared close X, the first part of the panel, labelled "Back"', () => {
    const root = rootOf(playScreen());
    const back = root.querySelector('#m-sub-back')!;
    expect(root.querySelector('.play-board')!.children[0]).toBe(back);
    expect([back.tagName, back.className, back.getAttribute('type')]).toEqual(['BUTTON', 'pclose', 'button']);
    const text = back.children[0];
    expect([text?.className, text?.getAttribute('data-i18n')]).toEqual(['x-label', 'menu.back']);
  });
});

describe('the Play menu reads the place when it is shown (#2588 AC-9)', () => {
  it('asks the leaderboard service once per show of the Play menu, never for another screen', () => {
    const screen = playScreen(SIGNED_IN);
    expect(screen.refreshPlace).toHaveBeenCalledTimes(1);   // mounted and shown
    screen.router.show('m-online-status');
    expect(screen.refreshPlace).toHaveBeenCalledTimes(1);
    screen.router.show('m-sub');
    expect(screen.refreshPlace).toHaveBeenCalledTimes(2);
  });
  it('a reply that arrives while the menu shows renders the place on the Ranked tile', () => {
    const screen = playScreen(SIGNED_IN);
    expect(screen.$('oc-ranked-place').hidden).toBe(true);
    screen.setBoard({ state: 'listed', row: { rank: 7, name: 'Me', country: 'DE', rating: 1500, games: 30, provisional: false, you: true } });
    expect(screen.$('oc-ranked-place').hidden).toBe(false);
  });
});

it('keeps the Play screen until both tournament screens are loaded, then opens the setup', () => {
  let arrive: () => void = () => {};
  const p = playScreen(SIGNED_IN, { whenTournament: then => { arrive = then; } });
  p.modes.select('tournament');
  expect([p.router.visible(), p.tournament.hidden]).toEqual(['m-sub', true]);
  arrive();
  expect([p.router.visible(), p.tournament.hidden]).toEqual(['m-tour', false]);
});

// #2980: the setup that arrives late starts the mode the player tapped for it, whatever was tapped in between.
it.each([['tournament', 'bot', 'm-tour'], ['bot', 'tournament', 'm-step2']] as const)('a late %s setup brings its mode back after a look at %s', (late, other, screen) => {
  let arrive: () => void = () => {};
  const p = playScreen(SIGNED_IN, { [late === 'bot' ? 'whenMatchSetup' : 'whenTournament']: (then: () => void) => { arrive = then; } });
  p.modes.select(late, true);
  p.modes.select(other, true);
  expect(p.session.mode).toBe(other);
  p.popTo('m-sub');
  const defaults = vi.mocked(p.applyModeDefaults).mock.calls.length;
  arrive();
  expect([p.router.visible(), p.session.mode]).toEqual([screen, late]);
  expect(vi.mocked(p.applyModeDefaults).mock.calls.length - defaults).toBe(late === 'bot' ? 1 : 0);
});
