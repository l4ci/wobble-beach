import type { Daytime } from '../../src/config/sky';
import { NEWS } from '../../src/data/news';
import type { BonusRunPorts, RunNow } from '../../src/ui/contracts/bonus-run';
import type { AccountSaveView, AccountUi } from '../../src/ui/contracts/account';
import { cloudOf } from './cloud-fixture';
import type { BoardView } from '../../src/ui/contracts/board';
import type { LeaderboardScope, LeaderboardView } from '../../src/ui/contracts/leaderboard';
import type { FriendsView } from '../../src/ui/contracts/friends';
import type { ReferralView } from '../../src/ui/contracts/referral';
import type { UiContext } from '../../src/ui/context';
import type { GameMode } from '../../src/config/rules';
import type { Device, Profile, ProfileStats, Settings } from '../../src/config/types';
import type { ColorName } from '../../src/data/colors';
import { defaultSkinRef } from '../../src/config/skin';
import { DEFAULT_BALL } from '../../src/data/balls';
import { ownedCounts } from '../../src/data/achievements';
import { achTiers, claimAchievement } from '../../src/profile/achievements';
import { newPlayerStats, type TourPlayer } from '../../src/tournament/model';
import { twoHumans } from '../../src/game/match-rules';
import type { AppState } from '../../src/game/state';
import { weeklyEventAt } from '@wobble/shared/protocol';
import type { SeasonId } from '../../src/data/seasons';
import type { EconomyPorts } from '../../src/ui/contracts/economy';
import type { WeeklyEventPorts } from '../../src/ui/contracts/weekly-event';
import type { CareerPorts } from '../../src/ui/screens/career-model';
import type { SessionView } from '../../src/ui/context';
import type { RankedMode, WeeklyEventDescriptor } from '@wobble/shared/protocol';
import { adminPorts, idleAdminView, settingsFixture } from './fixtures';
import type { FixtureContext, Mutable } from './types';

export interface ScreenOptions {
  profile?: boolean;
  /** Progress for the signpost (#3083): finished matches (42 without it), career step, and how many of today's three quests are done. */
  games?: number;
  careerStep?: number;
  questsDone?: number;
  daytime?: Daytime;
  playHistory?: Pick<Settings, 'playCounts' | 'lastPlayedMode'>;
  purist?: boolean;
  mode?: GameMode;
  /** Paused match menu instead of the start menu. */
  paused?: boolean;
  account?: 'signed-out' | 'signed-in' | 'loading';
  /** The cloud save of a signed-in account (#2888): in sync unless a case says otherwise. */
  saveStatus?: AccountSaveView['status'];
  /** More profiles on this device, for the menu under the profile button. */
  otherProfiles?: readonly Pick<Profile, 'id' | 'name' | 'country' | 'color'>[];
  previousVisit?: string;
  nudgeDue?: boolean;
  admin?: boolean;
  /** The leaderboard port of the profile settings (#1342); a profile is added so the picker has two. Actions mutate this view and emit `board.*` events. */
  /** `countryChangeAt`: the board country is locked until then (#1699); choosing a profile of another country rejects with it. */
  board?: { visibility?: BoardView['visibility']; status?: BoardView['status']; countryChangeAt?: number };
  /** The public leaderboard port (#1334): `view()` returns this object, so a case may mutate it and re-render; `refresh()` and the read of `open()` emit `leaderboard.refresh`; the fixture runs no reload. */
  leaderboard?: LeaderboardView;
  /** The board selected on the leaderboard screen (#1699); Global when the view carries no such board. */
  leaderboardScope?: LeaderboardScope;
  /** The ranked mode played last on this device (#2926). */
  lastRankedMode?: RankedMode;
  /** The friends port (#2326): `view()` returns this object, so a case may mutate it and re-render; reads and actions emit `friends.*` events and change nothing (a request answers `sent`). */
  friends?: FriendsView;
  /** A playtest runs and every news post is read, so only its entry is unread (#3082). */
  playtest?: boolean;
  /** Seasons of the day (#2950) and the hours left: of each, or one number per season in the same order. */
  seasons?: readonly SeasonId[];
  seasonHours?: number | readonly number[];
  /** The invite port (#1703): `view()` returns this object; `refresh()` emits `referrals.refresh`, `freshen()` (#2524) `referrals.freshen`; neither changes it. */
  referral?: ReferralView;
  /** The weekly event port with a pinned clock: the home shows the event chip (#1126). */
  weeklyEvent?: boolean;
  /** Phone-like environment: coarse pointer only, short side below the 2p lock threshold. */
  phone?: boolean;
  /** Touch device with a tilt sensor. */
  tilt?: boolean;
  gold?: number;
  xp?: number;
  /** The server's economy is live for the profile (#1346): the gold chip shows the server balance and this many gold waiting to be booked. */
  economy?: { gold: number; pending: number };
  /** Leave the reached achievement tiers unclaimed (#1406); by default the fixture profile has claimed every reached tier. */
  openClaims?: boolean;
  inventory?: readonly string[];
  /** The player's own sets (#2687): the slots of the profile, or a player without an account. Absent: a game without accounts. */
  ownSets?: { state: 'on' | 'signed-out'; slots?: Profile['outfits'] };
  skinParts?: readonly string[];
  devs?: [Device, Device];
  names?: [string, string];
  tourNames?: readonly string[];
  tourProfile?: boolean;
  custom?: boolean;
}

/** The public id of the demo account's board profile (#2325 T4), in the form of `isPublicId`. */
export const DEMO_PUBLIC_ID = 'Pq3xV9sLm2Rt8Kd4Hw6Ny1';
export const demoProfile = (inventory: readonly string[] = ['bumps']): Profile => ({
  id: 'p-ada', name: 'Ada', color: 'Orange', device: 'mouse', ball: DEFAULT_BALL, ballEquipmentVersion: 2, country: 'DE',
  skin: defaultSkinRef(), inventory: [...inventory],
});
export const demoStats = (gold: number, xp = 1450): ProfileStats => ({
  games: 42, wins: 25, losses: 17, points: 612, pointsAgainst: 540, touches: 1830, smashes: 96, faults: 21, longestRally: 17,
  botWins: [9, 6, 3], tournaments: 3, tournamentWins: 1, seconds: 5400, bestStreak: 6, streak: 2, botWatchSeconds: 30,
  shutouts: 2, comebacks: 3, turboWins: 4, bo3Wins: 8, cleanWins: 5, maxSmashGame: 7, secret: {}, gold, goldEarned: gold, xp,
});

export { adminPorts };

/** All economy ports, as production wires them; `offline` defaults to the active profile's `offline` mode (the toolbar's fallback). */
export function economyPorts(session: Pick<SessionView, 'profile'>, ports: Partial<EconomyPorts> = {}): Required<EconomyPorts> {
  const mode = ports.mode ?? ((): 'local' => 'local');
  return {
    shown: ports.shown ?? (() => null), mode, busy: ports.busy ?? (() => false), unconfirmed: ports.unconfirmed ?? (() => false),
    offline: ports.offline ?? (() => { const p = session.profile; return !!p && mode(p.id) === 'offline'; }),
  };
}

/** The weekly event port over a fixture clock; the starts emit `event.bot` (`{ event, level }`), `event.quick` and `event.host`. */
export function weeklyEventPorts(fixture: FixtureContext, now: () => number, checkOnline: () => Promise<WeeklyEventDescriptor> = () => Promise.resolve(weeklyEventAt(now()))): WeeklyEventPorts {
  return {
    now, checkOnline,
    startBot: (event, level) => fixture.emit({ name: 'event.bot', value: { event, level } }),
    quick: event => fixture.emit({ name: 'event.quick', value: event }), host: event => fixture.emit({ name: 'event.host', value: event }),
  };
}

/** The tile of the Bonus Run (#2976) with a run that goes on, or null; its button emits. */
export const bonusRunPorts = (fixture: FixtureContext, now: RunNow | null = null): BonusRunPorts => ({ load: () => Promise.resolve(), playing: () => false, now: () => now, open: () => fixture.emit({ name: 'run.open' }) });

/** The career port: `start` emits `career.start` with the opponent id, `open` emits `career.open` with its origin. */
export function careerPorts(fixture: FixtureContext): CareerPorts {
  return { start: id => fixture.emit({ name: 'career.start', value: id }), open: from => fixture.emit({ name: 'career.open', value: from }) };
}

/** Marks every reached tier as claimed (#1406), so a case without `openClaims` shows neither claim buttons nor a badge. */
export function settleClaims(stats: ProfileStats, profile: Profile): void {
  stats.achClaims = achTiers(stats, ownedCounts(profile.inventory));
}

/**
 * A full UiContext for the menu-family screens, layered over the Settings fixture. Every port either mutates
 * the fixture session or emits a visible event; none reaches a service. Screens the catalog does not mount
 * are stub handles that emit `screens.<name>.<call>` so a click never throws or navigates for real.
 */
export async function screenModel(fixture: FixtureContext, options: ScreenOptions = {}): Promise<{ ctx: UiContext; rerender(render: () => void): void }> {
  const model = settingsFixture(fixture, options.tilt ? 'tilt-permission' : 'default');
  const { ctx } = model;
  const { session, query } = ctx;
  const emit = (name: string, value?: unknown): void => fixture.emit({ name, value });
  const profile = options.profile ? demoProfile(options.inventory) : null;
  Object.assign(session, {
    profile, profiles: profile ? [profile] : [], stats: profile ? { [profile.id]: demoStats(options.gold ?? 120, options.xp) } : {},
    purist: !!options.purist, mode: options.mode ?? 'bot', devs: options.devs ?? ['wasd', 'arrows'], playerNames: options.names ?? ['Ada', 'Bo'],
    coopProf: [null, null], newsRead: [], ...options.playHistory, daytime: options.daytime ?? 'noon',
  });
  if (profile) Object.assign(session.stats[profile.id]!, { ...(options.games !== undefined && { games: options.games }), ...(options.careerStep !== undefined && { careerStep: options.careerStep }) });
  if (options.questsDone !== undefined) {
    const { questsToday } = await import('./quests-today');
    ctx.quests = questsToday(options.questsDone);
  }
  for (const [i, other] of (profile ? options.otherProfiles ?? [] : []).entries()) {
    session.profiles.push({ ...demoProfile(), ...other }); session.stats[other.id] = demoStats(0, 300 + i * 900);
  }
  if (profile && options.economy) { const live = options.economy; cloudOf(ctx).economy = economyPorts(session, { shown: () => ({ gold: live.gold, xp: 1450, pending: live.pending }) }); }
  if (profile && !options.openClaims) settleClaims(session.stats[profile.id]!, profile);
  if (options.skinParts && profile) profile.skin = { id: 'bumps', parts: [...options.skinParts] } as Profile['skin'];
  if (options.custom) session.custom = { ...session.custom, on: true };
  if (options.playtest) { ctx.playtest = { load: () => Promise.resolve(), level: () => 1, pickLevel() {}, startBot: level => emit('playtest.bot', level), startTeam: level => emit('playtest.2v2', level) }; session.newsRead.push(...NEWS.map(e => e.id)); }
  const q = query as Mutable<typeof query>;
  q.phase = options.paused ? 'paused' : 'menu'; q.menuMode = options.paused ? 'pause' : 'start';
  q.twoHumans = () => twoHumans({ session } as AppState);
  q.profileById = id => session.profiles.find(p => p.id === id) ?? null;
  q.profileAt = i => (i === 0 ? session.profile : null);
  const actions = ctx.actions as Mutable<typeof ctx.actions>;
  const event = (name: string) => (...args: unknown[]): void => emit(name, args.length > 1 ? args : args[0]);
  Object.assign(actions, {
    showQuests: event('quests.show'), showProfile: event('profile.show'), showOwnProfile: () => emit('own.show'), openNewProfile: () => emit('profile.new'), openPlayer: event('player.open'), openCredits: event('credits.open'), openFeedback: (from: string) => emit('feedback.open', from), openReplays: event('replays.open'),
    openInventory: event('inventory.open'), openWardrobe: event('wardrobe.open'), focusMenuFigure: event('scene.focusMenuFigure'), applyColors: event('colors.apply'),
    applyCoopProfiles: event('coop.apply'), applyProfileToPlayer1: event('profile.applyToPlayer1'), startMatch: event('match.start'),
    resumeGame: () => emit('match.resume'), toMainMenu: event('match.toMainMenu'), giveUp: (giver?: 0 | 1) => emit('match.giveUp', giver), showTournament: event('tournament.show'), secret: event('secret'),
    newGame: () => emit('match.newGame'), newRound: () => emit('round.new'), exitToMenu: () => emit('match.exitToMenu'), leaveTournament: () => emit('tournament.leave'),
    applyModeDefaults: () => emit('mode.pick', session.mode),
  });
  // Production always supplies the canonical sets list and purchase/equipment ports.
  const [{ COSMETIC_SETS }, { buy, buyStatus, buySet, setBuyStatus }, { wearItem, wearSet }, { colorOfItem }] = await Promise.all([
    import('../../src/data/cosmetic-sets'), import('../../src/profile/shop'), import('../../src/profile/inventory'), import('../../src/data/items'),
  ]);
  // The real shop rule on the fixture profile, like the set purchase below.
  actions.buyItem = id => {
    const p = session.profile, stats = p && session.stats[p.id], seasons = ctx.query.itemSeasons?.() ?? [];
    if (!p || !stats || buyStatus(p, stats, id, seasons).kind !== 'buyable') return false;
    buy(p, stats, id, seasons); emit('profile.buy', id);
    // The buy port wears what it bought on its buyer, as the app's `buyItem` does (#2576); a colour stays as it was in the catalog.
    if (!colorOfItem(id)) { wearItem(p, id); emit('profile.equip', id); }
    return true;
  };
  ctx.sets = { list: COSMETIC_SETS, buySet(id) {
    const p = session.profile, stats = p && session.stats[p.id];
    const set = COSMETIC_SETS.find(set => set.id === id), seasons = ctx.query.itemSeasons?.() ?? [];
    if (!p || !stats || !set || setBuyStatus(p, stats, set, seasons).kind !== 'buyable') return false;
    buySet(p, stats, id, seasons); emit('profile.buySet', id); return true;
  }, equipSet(id) {
    const p = session.profile;
    if (!p) return;
    wearSet(p, id); emit('profile.equipSet', id);
  }, previewSet: event('profile.previewSet') };
  if (options.ownSets) {
    const { state, slots } = options.ownSets, { saveOutfit, wearOutfit } = await import('../../src/profile/outfits');
    if (profile && slots?.length) profile.outfits = [...slots];
    ctx.outfits = {
      state: () => state, signIn: () => emit('account.open'), preview: event('profile.previewOutfit'),
      save(slot) { if (session.profile) { saveOutfit(session.profile, slot); emit('profile.saveOutfit', slot); } },
      wear(slot) { if (session.profile && wearOutfit(session.profile, slot)) emit('profile.wearOutfit', slot); },
    };
  }
  const profileActions = ctx.profileActions as Mutable<typeof ctx.profileActions>;
  Object.assign(profileActions, {
    equip: event('profile.equip'), preview: event('profile.preview'), clearPreview: event('profile.clearPreview'), unequip: event('profile.unequip'),
    refreshButton: () => {}, draft: () => ({ name: 'Sandy', country: 'DE', color: 'Türkis' }),
    create: (draft: { name: string }) => { emit('profile.create', draft); return { ...demoProfile(), name: draft.name }; },
    createFromDraft: (draft: unknown) => { emit('profile.createFromDraft', draft); return demoProfile(); },
    deleteActive: () => { emit('profile.deleteActive'); return demoProfile(); }, 
    switchTo: (id: string) => { session.profile = session.profiles.find(p => p.id === id) ?? session.profile; emit('profile.switchTo', id); },
    setName: (name: string) => { if (session.profile) session.profile.name = name; emit('profile.setName', name); },
    setCountry: (code: string) => { if (session.profile) session.profile.country = code; emit('profile.setCountry', code); },
    // The real profile-layer claim on the fixture stats; the game passes app/profile-service.ts `claimAchievement`.
    claimAchievement: (id: string): number => {
      const p = session.profile, st = p ? session.stats[p.id] : null;
      emit('profile.claimAchievement', id);
      return p && st ? claimAchievement(st, id, ownedCounts(p.inventory)) : 0;
    },
  });
  const handle = <T extends object>(name: string): T => new Proxy({} as T, {
    get: (_target, key) => typeof key === 'symbol' || key === 'then' ? undefined : (..._args: unknown[]) => { emit(`screens.${name}.${key}`); return undefined; },
  });
  // The Settings fixture's `screens` is a throwing Proxy (its get trap ignores assigned keys); replace it with the stub handles.
  const screens: UiContext['screens'] = {
    onboarding: handle('onboarding'), mainMenu: handle('mainMenu'), matchSetup: handle('matchSetup'), tournamentSetup: handle('tournamentSetup'),
    modeSelect: handle('modeSelect'), onlineLobby: handle('onlineLobby'), onlineStatus: handle('onlineStatus'),
  };
  (ctx as Mutable<UiContext>).screens = screens;
  if (options.phone) {
    Object.assign(ctx, { hasFine: false, hasCoarse: true });
    ctx.deviceEnv = () => ({ coarseOnly: true, shortSide: 390, gamepads: 0 });
  }
  if (options.account) {
    const signedIn = options.account === 'signed-in';
    const ready = options.account !== 'loading';
    const ui: AccountUi = {
      ready,
      view: { enabled: true, session: signedIn ? { accountId: 'a-1', isAdmin: false, csrfToken: 'fixture', previousVisit: options.previousVisit } : null, pendingConfirmation: false, busy: !ready, status: signedIn || !ready ? 'idle' : 'signed-out' },
      actions: { refresh: async () => {}, requestLink: async email => emit('account.requestLink', email), confirm: async () => {}, submitCode: async code => emit('account.submitCode', code), logout: async () => emit('account.logout') },
      saves: signedIn ? { view: { scope: 'a-1', epoch: 1, busy: false, status: options.saveStatus ?? 'ready', conflict: null }, actions: { refresh: async () => emit('saves.refresh'), resolve: async () => emit('saves.resolve'), newDevice: async () => emit('saves.newDevice') } } : undefined,
      open: section => emit('account.open', section),
    };
    cloudOf(ctx).account = ui;
    ctx.accountNudge = { due: !!options.nudgeDue, shown: () => emit('account.nudge.shown') };
  }
  if (options.board && profile) {
    session.profiles.push({ ...demoProfile(), id: 'p-bo', name: 'Bo', color: 'Blau', country: 'AT' });
    const view = { status: options.board.status ?? 'ready', visibility: options.board.visibility ?? 'public', boardProfileId: profile.id as string | null, saving: false, countryChangeAt: options.board.countryChangeAt ?? null } satisfies BoardView as Mutable<BoardView>;
    cloudOf(ctx).board = {
      view: () => ({ ...view }),
      setVisibility: async visibility => { emit('board.setVisibility', visibility); view.visibility = visibility; },
      // The demo account's public id (#2325 T4): the own card's share link.
      publicIdOf: id => (view.status === 'ready' && id === view.boardProfileId ? DEMO_PUBLIC_ID : null),
      choose: async id => {
        emit('board.choose', id);
        const country = (pid: string | null) => session.profiles.find(p => p.id === pid)?.country;
        if (view.countryChangeAt !== null && country(id) !== country(view.boardProfileId)) throw { countryChangeAt: view.countryChangeAt };
        view.boardProfileId = id;
      },
    };
  }
  if (options.leaderboard) {
    const view = options.leaderboard;
    let scope: LeaderboardScope = options.leaderboardScope ?? 'global', mode: RankedMode | null = null;
    const carries = (s: LeaderboardScope) => s === 'global' || !!view.reply?.regional.some(b => b.scope === s);
    cloudOf(ctx).leaderboard = {
      view: () => view, refreshPlace: () => emit('leaderboard.refreshPlace'), rankedEnded: () => emit('leaderboard.rankedEnded'), refresh: async () => emit('leaderboard.refresh'), open: () => emit('leaderboard.refresh'), close() {},
      scope: () => carries(scope) ? scope : 'global',
      select: s => { emit('leaderboard.select', s); scope = carries(s) ? s : 'global'; },
      // A case sets the reply of the mode itself (#2926); the port only follows it, so a chosen mode without its board stays on loading.
      mode: () => mode ?? view.reply?.mode ?? 'classic', selectMode: async m => { emit('leaderboard.mode', m); mode = m; }, lastMode: () => options.lastRankedMode ?? null,
    };
  }
  if (options.friends) {
    const view = options.friends;
    const done = (name: string) => async (publicId: string) => { emit(`friends.${name}`, publicId); return { ok: true, result: 'done' } as const; };
    cloudOf(ctx).friends = {
      view: () => view, search: async q => { emit('friends.search', q); return { state: 'found', players: [] }; }, refresh: async () => emit('friends.refresh'), poll: () => emit('friends.poll'),
      incoming: () => view.reply?.incoming.length ?? 0,
      send: async publicId => { emit('friends.send', publicId); return { ok: true, result: 'sent' }; },
      accept: done('accept'), decline: done('decline'), withdraw: done('withdraw'), remove: done('remove'),
      setAllowRequests: async on => { emit('friends.setAllowRequests', on); if (view.reply) (view.reply as { allowRequests: boolean }).allowRequests = on; return { ok: true, result: 'done' }; },
      online: () => view.reply?.friends.filter(f => view.presence?.[f.publicId] !== undefined && view.presence[f.publicId] !== 'offline').length ?? 0,
      setShowStatus: async on => { emit('friends.setShowStatus', on); if (view.reply) (view.reply as { showStatus?: boolean }).showStatus = on; return { ok: true, result: 'done' }; },
    };
  }
  if (options.referral) {
    const view = options.referral;
    cloudOf(ctx).referrals = { view: () => view, refresh: async () => emit('referrals.refresh'), freshen: async () => emit('referrals.freshen') };
  }
  const { seasons, seasonHours = 0 } = options;
  if (seasons) Object.assign(ctx.query, { itemSeasons: () => seasons, itemSeasonRemaining: (id: SeasonId) => (typeof seasonHours === 'number' ? seasonHours : seasonHours[seasons.indexOf(id)] ?? 0) * 3_600_000 });
  if (options.weeklyEvent) {
    const clock = Date.parse('2026-11-12T12:00:00Z');
    ctx.weeklyEvent = weeklyEventPorts(fixture, () => clock);
  }
  if (options.admin) cloudOf(ctx).admin = adminPorts(fixture, idleAdminView());
  return model;
}

export function tourPlayers(names: readonly string[], profileId: string | null = null): TourPlayer[] {
  const colors: ColorName[] = ['Orange', 'Blau', 'Grün', 'Pink', 'Gelb', 'Lila', 'Rot', 'Türkis'];
  return names.map((name, i): TourPlayer => ({ name, color: colors[i % colors.length], device: 'mouse', profileId: i === 0 ? profileId : null, stats: newPlayerStats() }));
}
