import { afterEach, describe, expect, it, vi } from 'vitest';
import { playScreen, SIGNED_IN, type Node } from './play-screen-dom';

// The real banner needs a browser DOM; the play screen only places it. The stub prepends what the real one does.
vi.mock('../../../src/ui/components/weekly-event-entry', () => ({
  mountWeeklyEventEntry: (container: Node) => {
    const el = (document as unknown as { createElement(tag: string): Node }).createElement('section');
    el.className = 'weekly-event'; el.innerHTML = '<button id="weekly-event-toggle"></button>';
    container.prepend(el);
    return { el, render() {}, open() {}, close() {}, dispose() {} };
  },
}));

afterEach(() => { vi.unstubAllGlobals(); });

const label = (n: Node) => n.id || n.className;
const ids = (nodes: Node[]) => nodes.map(n => n.id || n.dataset.mode || n.className);
const rootOf = (screen: ReturnType<typeof playScreen>) => screen.modes.el as unknown as Node;

describe('play menu groups (#1439)', () => {
  it('banner, Online, Solo, Two on one device: in this order, each group labelled by its visible heading', () => {
    const root = rootOf(playScreen(SIGNED_IN, { weeklyEvent: true }));
    const cards = root.querySelector('.cards')!;
    expect(cards.children.map(label)).toEqual(['weekly-event', 'mg-online', 'mg-solo', 'mg-local', 'playtest-strip']);
    for (const [group, heading, key] of [['mg-solo', 'mg-solo-title', 'menu.mode.groupSolo'], ['mg-local', 'mg-local-title', 'menu.mode.groupLocal'], ['mg-online', 'oc-title', 'menu.online.title']] as const) {
      const g = cards.children.find(c => c.id === group)!;
      expect(g.getAttribute('role'), group).toBe('group');
      expect(g.getAttribute('aria-labelledby'), group).toBe(heading);
      const h = g.children[0];
      expect([h.tagName, h.id, h.getAttribute('data-i18n')], group).toEqual(['H2', heading, key]);
    }
    const groupModes = (id: string) => cards.children.find(c => c.id === id)!.querySelectorAll('.modebtn').map(b => b.dataset.mode);
    expect(groupModes('mg-solo')).toEqual(['bot', 'bots']);
    expect(groupModes('mg-local')).toEqual(['2p', 'tournament']);
  });

  // #1663: the group alone takes its name from #oc-title. A card labelled by the same heading made a screen reader say Online twice.
  it('the Online heading lives in the group, once, and names only the group; the card keeps its buttons', () => {
    const root = rootOf(playScreen());
    const online = root.querySelector('#mg-online');
    expect(online?.querySelector('.online-card'), 'the card sits in the Online group').toBeTruthy();
    const card = online!.querySelector('.online-card')!;
    expect(root.querySelectorAll('#oc-title')).toHaveLength(1);
    expect(card.querySelector('#oc-title')).toBeNull();
    const tree = (n: Node): Node[] => [n, ...n.children.flatMap(tree)];
    const named = tree(online!).filter(n => n.getAttribute('aria-labelledby')?.split(/\s+/).includes('oc-title'));
    expect(named.map(label), 'one element announces Online').toEqual(['mg-online']);
    expect(ids(card.querySelectorAll('button'))).toEqual(['oc-quick', 'oc-ranked', 'oc-friend', 'oc-cup', 'oc-retry']);
    expect(root.querySelector('#m-mode-subtitle')).toBeNull();
  });

  it('no weekly event: no banner, the Online group with its heading comes first', () => {
    const root = rootOf(playScreen());
    const cards = root.querySelector('.cards')!;
    expect(cards.querySelector('.weekly-event')).toBeNull();
    expect(cards.children[0].id).toBe('mg-online');
    expect(cards.children[0].children[0].id).toBe('oc-title');
  });

  it('Tab order is the DOM order: Back, banner, Online controls, then the solo and local tiles', () => {
    const root = rootOf(playScreen(SIGNED_IN, { weeklyEvent: true }));
    const focusable = root.querySelectorAll('button').filter(b => !b.closest('[hidden], [inert]'));
    expect(ids(focusable)).toEqual(['m-sub-back', 'weekly-event-toggle', 'oc-quick', 'oc-ranked', 'oc-friend', 'oc-cup', 'bot', 'bots', '2p', 'tournament']);
    expect(root.querySelectorAll('button').some(b => Number(b.getAttribute('tabindex')) > 0)).toBe(false);
  });

  // #2309: one Back control on every menu screen. The play screen uses the card screens' close X, with the same id and label key.
  it('Back is the shared close X, a direct child of the screen, labelled "Back"', () => {
    const root = rootOf(playScreen());
    const back = root.querySelector('#m-sub-back')!;
    expect(root.children[0], 'first child: before the heading in Tab order').toBe(back);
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
