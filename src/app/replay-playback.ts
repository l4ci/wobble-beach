import { clipPlayerName } from '@wobble/shared/protocol';
import { ReplayPlayer } from '../game/replay-player';
import type { Session } from '../game/state';
import type { ReplayDoc } from '../storage/replay-codec';
import { FALLBACK_PLAYER_NAME } from '../storage/profile-codec';
import type { ReplayViewerUi } from '../ui/contracts/replay';

export interface ReplayState {
  loading: boolean;
  /** Where closing leads instead of the replay list: a replay from the admin screen (#3096). */
  back?: () => void;
}

/**
 * The replay viewer's playback port. `close` is the one replay close step: the viewer's Back runs it before it returns to
 * the library, and the screen-leave table (#2105) runs it when any other screen replaces the viewer. A public profile opened
 * from a player name keeps the paused replay until the way leads elsewhere than back to the viewer (#2373).
 */
export function createReplayPlayback(session: Pick<Session, 'replayPlayer'>, state: ReplayState): ReplayViewerUi {
  const S = session;
  /** A running match of others (#2895) has no timeline and its own port. */
  const replay = (): ReplayPlayer | null => { const p = S.replayPlayer; return p && !p.live ? p : null; };
  return {
    get view() { const p = replay(); return { tick: p?.tick ?? 0, length: p?.length ?? 0, playing: p?.playing ?? false, loading: state.loading, doc: p?.doc ?? null }; },
    get back() { return state.back; },
    toggle: () => { const p = replay(); if (p?.playing) p.pause(); else p?.play(); },
    pause: () => replay()?.pause(), seek: tick => replay()?.seek(tick), step: n => replay()?.step(n),
    close: () => { const p = replay(); if (!p) return; p.dispose(); S.replayPlayer = null; state.loading = false; state.back = undefined; },
  };
}

interface OpenerDeps {
  service: { setOpener(open: (doc: ReplayDoc) => void): void };
  /** Runs `run` once the viewer is mounted, in the same turn when it already is. */
  whenMounted(run: () => void): void;
  session: Pick<Session, 'replayPlayer'>;
  state: ReplayState;
  yieldFrame(): Promise<void>;
  show(): void;
  render(): void;
  started(): void;
  /** `shared`: from a link or a bug report, not from the list. */
  failed(shared: boolean, back?: () => void): void;
}
const TEAM_JOIN = ' + ';
/** A replay from elsewhere as the viewer gets it (#3152): its names follow the rule of the game, each name of a team (`teamName`) by itself, and it carries no profile ids. */
function sharedDoc({ publicIds: _ids, ...doc }: ReplayDoc): ReplayDoc {
  const clip = (name: string): string => clipPlayerName(name) || FALLBACK_PLAYER_NAME;
  const rule = (name: string): string => (doc.rules.team ? name.split(TEAM_JOIN).slice(0, 2).map(clip).join(TEAM_JOIN) : clip(name));
  return { ...doc, names: [rule(doc.names[0]), rule(doc.names[1])] };
}
/** Gives the replay service its opener and returns the one for shared links, whose own side is not the viewer's (#2887). */
export function bindReplayOpener(d: OpenerDeps): (doc: ReplayDoc, back?: () => void) => void {
  const open = (doc: ReplayDoc, shared: boolean, back?: () => void): void => { d.whenMounted(() => { void play(d, doc, shared, back); }); };
  d.service.setOpener(doc => { open(doc, false); });
  return (doc, back) => { open(sharedDoc(doc), true, back); };
}
async function play({ session: S, state, ...d }: OpenerDeps, doc: ReplayDoc, shared: boolean, back?: () => void): Promise<void> {
  const player = new ReplayPlayer(d.yieldFrame);
  S.replayPlayer = player; state.loading = true; state.back = back;
  d.show();
  // load() decodes and initializes before its first yield; draw never sees an empty match.
  const loading = player.load(doc, shared);
  d.render();
  try {
    await loading;
    if (S.replayPlayer === player) { player.play(); d.started(); }
  } catch {
    if (S.replayPlayer === player) { S.replayPlayer = null; state.loading = false; state.back = undefined; d.failed(shared, back); }
  } finally {
    if (S.replayPlayer === player) { state.loading = false; d.render(); }
  }
}
