import type { UiContext } from '../../src/ui/context';
import type { PlayTile } from '../../src/config/play-tiles';
import type { PlaytestPorts } from '../../src/ui/contracts/playtest';
import type { FixtureContext, SourceRef } from './types';
import { mountMainMenu } from '../../src/ui/screens/main-menu';
import { mountAppControls } from '../../src/ui/components/app-controls';

/**
 * Shared boot steps of the catalogue cases. Lives outside `cases/` because the manifest globs `cases/*.ts` as case groups.
 */

/** The production home on #menu, registered with the case's router; showing and rendering stay with the caller. */
export function mountHomeMenu(ctx: UiContext, root: HTMLElement = document.getElementById('menu')!): ReturnType<typeof mountMainMenu> {
  const home = mountMainMenu(root, ctx);
  ctx.router.register(home.def, home.el);
  return home;
}

/** The production PLAY panel over the production home, registered as in the app and open on the mode played last. */
export async function mountPlayPanel(ctx: UiContext, last?: PlayTile): Promise<ReturnType<typeof import('../../src/ui/screens/mode-select').mountModeSelect>> {
  const { mountModeSelect } = await import('../../src/ui/screens/mode-select');
  if (last) ctx.session.lastPlayTile = last;
  const modes = mountModeSelect(document.getElementById('menu')!, ctx);
  ctx.router.register(modes.def, modes.el);
  mountHomeMenu({ ...ctx, screens: { ...ctx.screens, modeSelect: modes } });
  ctx.router.show('m-sub');
  modes.render();
  document.getElementById('menubtn')!.classList.add('hidden');   // as in the game: no match to return to
  showToolbar(ctx);
  return modes;
}

/** The ports of a running playtest whose server pairs its players and takes votes; the starts are emitted. */
export function playtestPorts(fixture: FixtureContext): PlaytestPorts {
  let level = 1;
  return {
    load: () => Promise.resolve(), level: () => level, pickLevel: value => { level = value; },
    startBot: value => fixture.emit({ name: 'playtest.bot', value: String(value) }), startTeam: value => fixture.emit({ name: 'playtest.2v2', value: String(value) }),
    online: { quick: () => fixture.emit({ name: 'playtest.quick' }), friend: () => fixture.emit({ name: 'playtest.friend' }) },
    feedback: { last: () => ({ votes: {}, comment: '' }), send: () => Promise.resolve(), due: () => false, holds: () => false, finished: () => {}, refresh: () => Promise.resolve(), offers: () => 'vote' as const, playsOnline: () => true },
  };
}

/** The production toolbar on the page body, shown. */
export function showToolbar(ctx: UiContext): ReturnType<typeof mountAppControls> {
  const toolbar = mountAppControls(document.body, ctx);
  toolbar.update({ visible: true });
  return toolbar;
}

/** The card host (#cardwrap) the card screens mount into. */
export const cardRoot = (): HTMLElement => document.getElementById('cardwrap')!;
/** A source reference to a production screen module under src/ui/screens/. */
export const screenSrc = (file: string, symbol: string, selector?: string): SourceRef => ({ file: `src/ui/screens/${file}`, symbol, selector });
/** The note of cases that run a production view over fixture ports. */
export const PORTS_NOTE = 'Production view + fixture ports: handlers run, actions are emitted as events, nothing leaves the frame.';
