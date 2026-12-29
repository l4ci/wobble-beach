import { describe, expect, it, vi } from 'vitest';
import { SCREEN_IDS, type ScreenId } from '../../../src/config/screens';
import { createScreenLeave } from '../../../src/app/navigation/screen-leave';
import { createReplayPlayback } from '../../../src/app/replay-playback';

type Call = 'replay' | 'watch' | 'quests' | 'stats' | 'ownProfile' | 'profile' | 'inventory' | 'settings';

function fixture(state: { replayOpen?: boolean; watching?: boolean; questsHidden?: boolean; settingsTarget?: boolean } = {}) {
  const calls: Call[] = [];
  let player = state.replayOpen ?? false;
  const leave = createScreenLeave({
    replay: { open: () => player, close: () => { calls.push('replay'); player = false; } },
    watch: { open: () => state.watching ?? false, close: () => { calls.push('watch'); } },
    quests: { hidden: () => state.questsHidden ?? true, leave: () => { calls.push('quests'); } },
    stats: { leave: () => { calls.push('stats'); } },
    ownProfile: { leave: () => { calls.push('ownProfile'); } },
    profile: { leave: () => { calls.push('profile'); } },
    inventory: { close: () => { calls.push('inventory'); } },
    settings: { target: () => state.settingsTarget ? 'pause' : null, close: () => { calls.push('settings'); } },
  });
  return { leave, calls };
}

// Every address route intake distinguishes, plus one it does not know.
const PATHS = ['', '/me', '/onboarding', '/settings', '/play', '/play/bot', '/play/online/status', '/profile', '/profile/account', '/account',
  '/profile/invite', '/profile/stats', '/profile/achievements', '/inventory', '/replays', '/replays/view', '/watch', '/watch/match', '/credits', '/career',
  '/news/n1', '/leaderboard', '/p/AbCdEfGhIjKlMnOpQrSt-_', '/admin', '/tournament', '/match/bot', '/match/bot/pause', '/nope'];

/**
 * The route intake's leave rules as `apply` wrote them before the table (screen-routes.ts at fd3ae606a), plus #2325: a player
 * profile (`/p/<id>`) opened from the leaderboard keeps the profile under it, like the leaderboard does; and #2373: a player
 * profile opened from a name in the replay viewer keeps the replay under it until the way leads elsewhere.
 * #2888: no panel keeps the profile editor or the statistics under it any more, the Account panel belongs to the Settings transaction
 * like the editor, and `/profile/invite` leads to Friends. #3076: `/profile/stats` is the former address of My profile.
 */
function routeBefore(previous: ScreenId | null, path: string, settingsTarget: boolean): { calls: Call[]; returned: boolean } {
  const editor = ['/settings', '/account', '/profile', '/profile/account'].includes(path);
  const calls: Call[] = [];
  if ((previous === 'm-replay-viewer' || previous === 'm-player') && path !== '/replays/view' && !path.startsWith('/p/')) calls.push('replay');
  if (previous === 'm-watch-view' && path !== '/watch/match') calls.push('watch');
  if (previous === 'm-quests-screen') calls.push('quests');
  if (previous === 'm-stats' && path !== '/profile/achievements') calls.push('stats');
  if (previous === 'm-me' && path !== '/me' && path !== '/profile/stats') calls.push('ownProfile');
  if (previous === 'm-profile' && path !== '/profile') calls.push('profile');
  if (previous === 'm-inventory' && path !== '/inventory') calls.push('inventory');
  const settings = (previous === 'm-settings' || previous === 'm-profile' || previous === 'm-account') && !editor && settingsTarget;
  if (settings) calls.push('settings');
  return { calls, returned: settings };
}

/** The show path's leave rules as `onShow` wrote them before the table (wire/routing.ts at fd3ae606a), plus #2373: the profile keeps the replay. */
function showBefore(next: ScreenId, questsHidden: boolean, replayOpen: boolean): Call[] {
  const calls: Call[] = [];
  if (next !== 'm-quests-screen' && questsHidden) calls.push('quests');
  if (next !== 'm-replay-viewer' && next !== 'm-player' && replayOpen) calls.push('replay');
  return calls;
}

describe('screen leave table', () => {
  it('route intake leaves the same screens as before for every (previous, path) pair', () => {
    let pairs = 0;
    for (const previous of [null, ...SCREEN_IDS]) {
      for (const path of PATHS) {
        for (const settingsTarget of [false, true]) {
          // The replay row runs only while a player exists, as the viewer is open with one.
          const f = fixture({ replayOpen: true, settingsTarget });
          const returned = f.leave.route(previous, path);
          const want = routeBefore(previous, path, settingsTarget);
          expect([...f.calls].sort(), `${previous} -> ${path} (target ${settingsTarget})`).toEqual([...want.calls].sort());
          expect(returned, `${previous} -> ${path} returned`).toBe(want.returned);
          pairs++;
        }
      }
    }
    expect(pairs).toBe((SCREEN_IDS.length + 1) * PATHS.length * 2);
  });

  it('a direct show leaves the same screens as before for every next screen and state', () => {
    for (const next of SCREEN_IDS) {
      for (const questsHidden of [false, true]) {
        for (const replayOpen of [false, true]) {
          const f = fixture({ questsHidden, replayOpen });
          f.leave.show(next);
          expect([...f.calls].sort(), `show ${next} (quests hidden ${questsHidden}, replay ${replayOpen})`).toEqual(showBefore(next, questsHidden, replayOpen).sort());
        }
      }
    }
  });

  it('runs the route leaves in the order route intake ran them', () => {
    const f = fixture({ settingsTarget: true });
    f.leave.route('m-profile', '/credits');
    expect(f.calls).toEqual(['profile', 'settings']);
  });

  it('keeps the replay under a profile opened from a player name and disposes it once the way leads elsewhere (#2373)', () => {
    const back = fixture({ replayOpen: true });
    back.leave.route('m-replay-viewer', '/p/AbCdEfGhIjKlMnOpQrSt-_'); back.leave.show('m-player');
    back.leave.route('m-player', '/replays/view'); back.leave.show('m-replay-viewer');
    expect(back.calls.filter(c => c === 'replay')).toEqual([]);

    const away = fixture({ replayOpen: true });
    away.leave.route('m-replay-viewer', '/p/AbCdEfGhIjKlMnOpQrSt-_'); away.leave.show('m-player');
    away.leave.route('m-player', ''); away.leave.show('m-step1');
    expect(away.calls.filter(c => c === 'replay')).toHaveLength(1);

    // A profile opened from the leaderboard has no replay under it: closing it runs no replay close.
    const board = fixture();
    board.leave.route('m-player', '/leaderboard'); board.leave.show('m-leaderboard');
    expect(board.calls.filter(c => c === 'replay')).toEqual([]);
  });

  it('disposes the replay player exactly once, leaving by a URL change or by a match-driven show', () => {
    const byUrl = fixture({ replayOpen: true });
    byUrl.leave.route('m-replay-viewer', '/replays');
    byUrl.leave.show('m-replays');   // the show the route intake ends in
    expect(byUrl.calls.filter(c => c === 'replay')).toHaveLength(1);

    const byShow = fixture({ replayOpen: true });
    byShow.leave.show('gameover');
    byShow.leave.show('m-step1');
    expect(byShow.calls.filter(c => c === 'replay')).toHaveLength(1);
  });

  it('ends watching a match when any other screen shows (#2895)', () => {
    const f = fixture({ watching: true, questsHidden: false });
    f.leave.show('m-watch-view'); expect(f.calls).toEqual([]);
    f.leave.show('m-replays'); expect(f.calls).toEqual(['watch']);
  });

  it('leaving the viewer by a URL change while a replay loads runs the viewer close: player gone, loading false', () => {
    const dispose = vi.fn();
    const S = { replayPlayer: { dispose } as unknown as NonNullable<Parameters<typeof createReplayPlayback>[0]['replayPlayer']> | null };
    const replayState = { loading: true };
    const playback = createReplayPlayback(S, replayState);
    const leave = createScreenLeave({
      replay: { open: () => !!S.replayPlayer, close: () => playback.close() }, watch: { open: () => false, close: vi.fn() },
      quests: { hidden: () => true, leave: vi.fn() }, stats: { leave: vi.fn() }, ownProfile: { leave: vi.fn() }, profile: { leave: vi.fn() },
      inventory: { close: vi.fn() }, settings: { target: () => null, close: vi.fn() },
    });
    leave.route('m-replay-viewer', '/replays');
    leave.show('m-replays');
    expect(replayState.loading).toBe(false);
    expect(S.replayPlayer).toBeNull();
    expect(dispose).toHaveBeenCalledOnce();
  });
});


it('the shop address alias keeps an open wardrobe in place (#2296)', () => {
  const f = fixture();
  f.leave.route('m-inventory', '/shop');
  expect(f.calls).toEqual([]);
});
