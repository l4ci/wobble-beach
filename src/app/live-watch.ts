import { parseWatchList, ROUTES, type WatchLook } from '@wobble/shared/protocol';
import { onlineColors } from '../game/online-match';
import type { Session } from '../game/state';
import { SIM_VERSION } from '../sim/version';
import type { LiveMatchesView, LiveMatchView, LiveWatchUi } from '../ui/contracts/live-watch';

/** How old the list may get while a screen needs it: Watch shows it, the main menu only has to know on which tab Watch opens (#3081). */
const REFRESH_MS = { home: 60_000, list: 10_000 } as const;
/** How often a list that nobody sees is looked at, so that it loads soon after an own match. */
const HIDDEN_MS = 1_000;
/** Both addresses sit next to signaling, so a test server moves all three at once. */
export function watchUrls(signalUrl: string): { socket: string; list: string } {
  const base = signalUrl.replace(/\/signal$/, '');
  return { socket: `${base}/watch`, list: `${base.replace(/^ws/, 'http')}${ROUTES.watchMatches.path}?sim=${SIM_VERSION}` };
}

/** Both players as the court shows them: the guest of two equal colours gets another one. */
export function inCourtColors([a, b]: readonly [WatchLook, WatchLook]): [WatchLook, WatchLook] {
  const colors = onlineColors([a, b]);
  return [{ ...a, color: colors[0] }, { ...b, color: colors[1] }];
}

export interface LiveWatchDeps {
  session: Pick<Session, 'replayPlayer'>;
  now(): number;
  visible(): boolean;
  /** Whether the device has a connection at all. */
  online(): boolean;
  /** `pass`: who asks, for the matches only friends may watch (`identify`). */
  fetchList(pass: string | null): Promise<{ status: number; body: unknown }>;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  /** The list, or what is known of the match, changed. */
  changed(): void;
  /** Shows the spectator screen and runs `start` once everything that plays and draws a match is loaded, if it is still `wanted` then. */
  showMatch(start: (create: (d: LiveWatchDeps, host: WatchHost) => WatchedMatch) => void, wanted: () => boolean): void;
  showList(): void;
}

/** What plays the watched match; `view` is null while there is none. */
/** `full`: the match had no place left; leads away from the screen. */
export interface WatchHost { pass(): string | null; full(): void }
export interface WatchedMatch { readonly view: LiveMatchView | null; start(id: string): void; again(): void; close(): void }

/** A match picked outside the list (#2895): in a tournament between devices. `pass`: who asks. */
export interface WatchFrom { pass: string; /** Leads back to where it was picked. */ back(): void; /** The last place was gone. */ full(): void }

export interface LiveWatch extends LiveWatchUi {
  open(id: string, from?: WatchFrom): void;
  /** The device went offline or came back. */
  connection(): void;
  /** Something else takes the screen: a match whose code still loads does not open any more. */
  cancel(): void;
  /** Another player asks from now on, or nobody who is signed in (null). */
  identify(pass: string | null): void;
}

/**
 * The spectator's side of live watching (#2895): the list of running matches and one watched match. The match runs in `session.replayPlayer`,
 * so nothing of it reaches this player's statistics, quests, rewards, replays or status.
 */
export function createLiveWatch(d: LiveWatchDeps): LiveWatch {
  let list: LiveMatchesView = { state: 'loading', running: 0, matches: [], full: false };
  /** The server answered that it has no live watching: only a screen that opens later asks again. */
  let absent = false;
  let wanted: keyof typeof REFRESH_MS | null = null, timer: unknown = null, loadedAt = -Infinity, failures = 0, request = 0;
  let watched: WatchedMatch | null = null, pass: string | null = null, from: WatchFrom | null = null;
  /** Counts the matches asked for: only the last one opens, and none after `cancel` or `close`. */
  let opening = 0;

  const setList = (next: Partial<LiveMatchesView>): void => { list = { ...list, ...next }; d.changed(); };
  function schedule(): void {
    if (timer !== null) d.clearTimeout(timer);
    timer = null;
    if (!wanted || absent || !d.online()) return;
    timer = d.setTimeout(due, Math.max(0, REFRESH_MS[wanted] - (d.now() - loadedAt)));
  }
  function due(): void { timer = null; if (d.visible()) void load(); else timer = d.setTimeout(due, HIDDEN_MS); }
  function refresh(): void {
    if (!wanted || (loadedAt !== -Infinity && d.now() - loadedAt < REFRESH_MS[wanted])) { if (timer === null) schedule(); return; }
    if (timer !== null) d.clearTimeout(timer);
    timer = null;
    // The first reader does not wait, a list from before is due.
    if (loadedAt === -Infinity || d.visible()) void load(); else schedule();
  }
  async function load(): Promise<void> {
    const mine = ++request;
    if (!d.online()) { setList({ state: 'off', running: 0, matches: [], full: false }); return; }
    loadedAt = d.now();
    const reply = await d.fetchList(pass).catch(() => null);
    if (mine !== request) return;
    const parsed = reply?.status === 200 ? parseWatchList(reply.body) : null;
    failures = parsed ? 0 : failures + 1;
    absent = reply?.status === 404;
    schedule();
    if (parsed) setList({ state: 'ready', running: parsed.running, matches: parsed.matches.map(m => ({ ...m, looks: inCourtColors(m.looks) })) });
    else if (absent) setList({ state: 'off', running: 0, matches: [] });
    // One lost request leaves a list that is still about right.
    else if (list.state !== 'ready' || failures > 1) setList({ state: 'failed' });
  }

  return {
    get list() { return list; },
    get match() { return watched?.view ?? null; },
    want(screen) {
      if (screen !== wanted) {
        wanted = screen;
        if (timer !== null) d.clearTimeout(timer);
        timer = null;
        if (screen !== 'list') list = { ...list, full: false };
      }
      refresh();
    },
    refresh() { if (!absent) refresh(); },
    connection() {
      if (timer !== null) d.clearTimeout(timer);
      timer = null; loadedAt = -Infinity; failures = 0;
      if (d.online() && !absent) setList({ state: 'loading' });
      if (wanted || !d.online()) void load();
    },
    identify(next) {
      if (next === pass) return;
      pass = next; loadedAt = -Infinity;
      if (next === null) {
        // Neither the list on screen nor an answer on its way may show what only a friend may see.
        request++;
        const open = list.matches.filter(m => m.kind !== 'private'), gone = list.matches.length - open.length;
        if (gone) setList({ running: list.running - gone, matches: open });
      }
      if (!wanted) return;
      if (timer !== null) d.clearTimeout(timer);
      due();
    },
    retry() { setList({ state: 'loading' }); void load(); },
    open(id, by) {
      const mine = ++opening;
      list = { ...list, full: false };
      d.showMatch(create => {
        from = by ?? null;
        (watched ??= create(d, { pass: () => (from ? from.pass : pass), full() {
          if (from) { from.full(); return; }
          list = { ...list, full: true }; loadedAt = -Infinity;
          d.showList();
        } })).start(id);
      }, () => mine === opening);
    },
    others() { if (from && watched?.view) from.back(); else d.showList(); },
    noPlace() { setList({ full: true }); },
    again() { watched?.again(); },
    cancel() { opening++; },
    close() { opening++; watched?.close(); },
  };
}
