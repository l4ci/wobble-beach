import { effectiveBotLevel } from '../game/weekly-event';
import { effSets } from '../config/rules';
import { careerIndex } from '../data/career';
import { careerMatch } from '../game/career';
import { offRecord } from '../game/match-counts';
import { BALL_EQUIPMENT_VERSION, DEFAULT_BALL, ballById } from '../data/balls';
import { FREE_COLORS, fallbackColor } from '../data/colors';
import { ownedColors } from '../profile/colors';
import type { InputCapabilities } from '../profile/input-selection';
import { defaultInputs, effectiveInputs, forgetDeletedProfile, inputKey, legacyInputs, preferredInputs, reduceInputs, type InputDevice, type InputSelection } from '../profile/input-selection';
import { recordResult } from '../tournament/run';
import { randomName } from '../data/names';
import { mathRng } from '../sim/rng';
import type { MatchStats, Side } from '../sim/types';
import type { NewProfile } from '../ui/contracts/actions';
import { newId, newProfileStats, statsIn, freeColor as pickFreeColor } from '../profile/model';
import { mutateWithUnlocks } from '../profile/achievements';
import { createRecentUnlocks } from '../profile/recent-unlocks';
import { bumpSecret, recordLinkJoin as addLinkJoin, recordRunBest as recordRunBestIn, recordTournament } from '../profile/stats';
import { gameResultOf, idleSides, matchResultOf, payModeOf, type PlayedMatch } from '../profile/canonical-match';
import { seatView } from '../profile/seat-view';
import { ownTeamSide } from '../game/team-match';
import { previewRunningGame } from '../profile/preview';
import { applyAward, fullMatchOf, gameAwards, giveUpBase, shownEconomy, type Award, type EarlyEnd } from '../profile/economy';
import { atSetBreak, matchPoints } from '../profile/settle';
import { podiumFirst, tournamentAwards } from '../profile/tournament-awards';
import { normProfile as decodeProfile } from '../storage/profile-codec';
import { visibleFeatures } from '../profile/features';
import type { Profile, ProfileRef, ProfileStats } from '../config/types';
import { t } from '../i18n';
import { assignMenuSkins, clearPreview, equipSkin, previewSkin, previewWholeSkin } from '../game/skins';
import * as outfits from '../profile/outfits';
import { ruleInputs } from '../game/session';
import { matchLiveness } from '../game/match-liveness';
import { createFxRng } from './fx-rng';
import { createProfileFeedback, type FeedbackPorts } from './profile-feedback';
import { rerollPick, unequip, wearItem, wearSet } from '../profile/inventory';
import { colorOfItem, cosmeticById, type ItemSlot } from '../data/items';
import { ACH, ownedCounts } from '../data/achievements';
import { cosmeticSetById } from '../data/cosmetic-sets';
import type { ColorName } from '../data/colors';
import { onlineProfileAt } from '../game/online-match';
import type { OnlineEvent } from '../game/online-terminal';
import { createMatchSettlement, type SettleOutcome } from './match-settlement';
import { createSettlement, type CareerContext, type SeatResult } from './settlement';
import { isMatchLive, isMatchPresent } from '../sim/phase-class';
import type { EconomyPort } from './economy-port';
import type { Host } from './host';
import type { Persistence } from './persistence';
import type { Quests } from './quests';
import { uiSound } from '../audio/ui-sounds';

// legacy: decodeProfile returns null for garbage, but every caller here passes a well-formed object
const normProfile = (p: unknown): Profile => decodeProfile(p, () => newId(mathRng)) as Profile;
const freeColor = (exclude: readonly string[], pool?: readonly ColorName[]) => pickFreeColor(exclude, mathRng, pool);
/** Maps a result that is a promise only when the server answers; a local one stays synchronous. */
const after = <T, R>(x: T | Promise<T>, f: (x: T) => R): R | Promise<R> => (x instanceof Promise ? x.then(f) : f(x));

/** The profile fields the onboarding screen collects (the screen's draft has exactly these). */
export interface NewProfileDraft { name: string; color: ColorName; inputs: InputSelection; explicitInputs: boolean; country: string }

export interface ProfileServiceDeps {
  host: Pick<Host, 'app' | 'repo' | 'applyColors' | 'twoHumans'>;
  persistence: Pick<Persistence, 'reportSave' | 'saveProfile' | 'saveStatsOf'>;
  quests: Pick<Quests, 'activateQuestProfile' | 'settleQuestMatch' | 'settleQuestGiveUp' | 'settleQuestDeparture'> & { quests: Pick<Quests['quests'], 'claim'> };
  /** Called after every profile save (rename, country, switch, create, delete); the public board entry follows from it. */
  boardChanged?: () => void;
  /** The profile is gone from this device: results queued for it have no profile to book to (#1346). */
  profileDeleted?: (profileId: string) => void;
  /** Every money command and who owns the numbers (#1600): the client, or the server's economy (#1346). */
  economy: EconomyPort;
  /** The DOM-bound leaves (toasts, profile button, device capabilities); wiring passes the real ones. */
  ui: FeedbackPorts & { inputCapabilities: () => InputCapabilities };
}

export type ProfileService = ReturnType<typeof createProfileService>;

/** Profile, stats and achievement operations on the host's session. */
export function createProfileService(d: ProfileServiceDeps) {
  const { app, repo, applyColors, twoHumans } = d.host;
  const S = app.session;
  const { devs, playerNames, tour, match } = S;
  const { reportSave, saveStatsOf } = d.persistence;
  const saveProfile = (): void => { d.persistence.saveProfile(); d.boardChanged?.(); };
  const { activateQuestProfile, settleQuestMatch, settleQuestGiveUp, settleQuestDeparture } = d.quests;
  // ---------- Profile, stats, achievements ----------
  // Profile state (S.profile = active profile, S.profiles = all, S.coopProf = profile ids per side) lives in app.session
  function inputSelection(id: string | null = S.profile?.id ?? null): InputSelection {
    const prefs = S.inputPreferences;
    if (prefs.version === 0 && !prefs.choices[inputKey(id)] && !prefs.deleted.includes(inputKey(id))) {
      const legacy = legacyInputs(profileById(id)?.device, d.ui.inputCapabilities());
      if (legacy) return reduceInputs(legacy, d.ui.inputCapabilities());
    }
    return preferredInputs(prefs, id, d.ui.inputCapabilities());
  }
  /** The active profile's devices as this device can use them now (tilt denied and unsupported ones resolved). */
  function effectiveSelection(): InputDevice[] {
    return effectiveInputs(inputSelection(), d.ui.inputCapabilities(), app.ui.tiltDenied);
  }
  function setInputs(selection: InputSelection, id: string | null = S.profile?.id ?? null): void {
    const choice = selection.length === 1 ? [...selection] : reduceInputs(selection, d.ui.inputCapabilities()); // one device per identity, whatever the caller passes
    S.inputPreferences.choices[inputKey(id)] = choice;
    reportSave(repo.setInputSelection(id, choice));
    if (!twoHumans()) devs[0] = effectiveSelection()[0];
  }
  function profileById(id: ProfileRef | undefined): Profile | null { return S.profiles.find(p => p.id === id) || null; }
  function setActiveProfile(p: Profile | null): void {
    S.profile = p; saveProfile();
    applyProfileToPlayer1(); applyColors(false); refreshProfileButton();
    activateQuestProfile();
    if (p) d.economy.activated(p.id);
  }
  /** Redraws the profile button; without visible progress (purist mode) without level. */
  function refreshProfileButton(): void {
    feedback.profileButton(S.profile, S.profile && visibleFeatures(S).progression ? xpOf(S.profile) : null);
  }
  /** What "New profile" suggests (#2888); nothing exists until `newProfile` gets it back. */
  function profileDraft(): NewProfile {
    return { name: randomName(Math.random), color: freeColor(S.profiles.map(q => q.color), FREE_COLORS), country: (S.profile as Profile).country };
  }
  function newProfile(d: NewProfile = profileDraft()): Profile {
    const np = normProfile({ name: d.name || randomName(Math.random), color: d.color, ball: DEFAULT_BALL, ballEquipmentVersion: BALL_EQUIPMENT_VERSION, country: d.country });
    S.profiles.push(np); S.stats[np.id] = newProfileStats(); setActiveProfile(np); return np;
  }
  function switchProfile(id: string): void { setActiveProfile(profileById(id)); }
  function deleteActiveProfile(): Profile {
    const gone = S.profile as Profile; S.profiles = S.profiles.filter(p => p !== gone);
    forgetDeletedProfile(S.inputPreferences, gone.id);
    reportSave(repo.deleteInputSelection(gone.id));
    delete S.stats[gone.id]; reportSave(repo.deleteStats(gone.id));
    d.profileDeleted?.(gone.id);
    S.coopProf = S.coopProf.map(id => id === gone.id ? null : id) as typeof S.coopProf;
    setActiveProfile(S.profiles[0] ?? null); return gone;
  }
  // Onboarding done: create and activate the profile (the screen switches the view)
  function createProfile(d: NewProfileDraft): Profile {
    S.profile = normProfile({ name: d.name || randomName(Math.random), color: d.color, ball: DEFAULT_BALL, ballEquipmentVersion: BALL_EQUIPMENT_VERSION, country: d.country });
    S.profiles.push(S.profile); S.stats[S.profile.id] = newProfileStats(); saveProfile();
    if (d.explicitInputs) setInputs(d.inputs, S.profile.id);
    applyProfileToPlayer1(); applyColors(true);
    activateQuestProfile();
    S.firstMatch = 'due';   // the onboarded player's first PLAY starts a match at once (#2160)
    return S.profile;
  }
  // Which profile plays on side i? (null = none → no stats for this side)
  function profileAt(i: number): Profile | null {
    const own = ownTeamSide(S);
    if (own !== undefined) return own === i ? S.profile : null;   // two against two (#3327): only the player of this device, on their side
    if (S.mode === 'bot') return i === 0 ? S.profile : null;
    if (S.mode === '2p') return profileById(S.coopProf[i]);
    if (S.mode === 'online') return onlineProfileAt(S, i);   // only this device's profile; the opponent's is theirs to record
    if (S.mode === 'tournament' && tour.cur) { const pl = i === 0 ? tour.cur.a : tour.cur.b; return profileById(pl.profileId); }
    return null;
  }
  // Local coop: take name, colour (and, when pinning, the device) from the chosen profiles
  function applyCoopProfiles(): void {
    const pool = ownedColors(S.profile);
    for (let i = 0; i < 2; i++) {
      const p = profileAt(i); if (!p) continue;
      playerNames[i] = p.name;
      // A profile's colour outside the host's pool gives this side a pool colour; the profile keeps its own
      const other = i === 0 ? S.botColorChoice : S.playerColor;
      const c = pool.includes(p.color) ? p.color : fallbackColor([other], pool) ?? pool[0];
      if (i === 0) S.playerColor = c; else S.botColorChoice = c;
    }
    if (S.playerColor === S.botColorChoice && S.playerColor !== 'random') S.botColorChoice = freeColor([S.playerColor], pool);
  }
  /**
   * The active profile as player 1. A match on screen keeps its names and devices (#2776): then only the colour pick of the
   * profile's own side changes, which the next match start reads. The attract match has no players, so it does not count.
   */
  function applyProfileToPlayer1(): void {
    assignMenuSkins(app, S.profile);
    if (!S.profile) return;
    if (!S.attract && isMatchPresent(match.phase)) {
      if (S.mode !== '2p' || profileAt(0) === S.profile) S.playerColor = S.profile.color;
      else if (profileAt(1) === S.profile) S.botColorChoice = S.profile.color;
      return;
    }
    playerNames[0] = S.profile.name; S.playerColor = S.profile.color;
    if (!twoHumans()) devs[0] = effectiveSelection()[0];   // single human: 'auto' (all devices) stays valid, applyModeDefaults concretizes it for two
  }

  // ---------- Profile fields: mutate, save, apply follow-ups (one place) ----------
  /** Writes a field of the active profile; `follow` runs only after the save. */
  function editProfile(mutate: (p: Profile) => void, follow?: () => void): void {
    const p = S.profile; if (!p) return;
    mutate(p); saveProfile(); follow?.();
  }
  function setProfileName(name: string): void {
    editProfile(p => { p.name = name; }, () => { if (S.mode !== '2p') applyProfileToPlayer1(); });
  }
  /** Follow-ups of a new colour; the wardrobe sets colours too, outside the editor's close refresh. */
  function refreshColor(): void { applyProfileToPlayer1(); applyColors(false); refreshProfileButton(); }
  /** Writes the colour; `random` keeps (true) or clears (false) the Random flag. */
  function writeColor(color: Profile['color'], random: boolean): void {
    editProfile(p => { p.color = color; if (random) p.colorRandom = true; else delete p.colorRandom; }, refreshColor);
  }
  /** A concrete colour turns Random off. */
  function setProfileColor(color: Profile['color']): void { writeColor(color, false); }
  /** Cosmetic draws (#577) use the cosmetics stream, never Math.random (see fx-rng.ts). */
  // A fixed debug seed keeps harness runs repeatable, like botRng in wiring.ts.
  const pickRng = createFxRng((import.meta.env.DEV || __WB_DEBUG_HOOK__) && typeof location !== 'undefined' && new URLSearchParams(location.search).get('wbdebug') === '1' ? 281 : undefined);
  const pickSource = (): number => pickRng.next();
  /** Equips Random for the ball or colour (also rerolls while it is already worn). Draws only owned items; `ball`/`color` keep the concrete pick. */
  function equipRandom(kind: 'ball' | 'color'): void {
    const p = S.profile; if (!p) return;
    uiSound('equip');
    if (kind === 'ball') { p.ballRandom = true; p.ball = rerollPick(p, 'ball', pickSource); clearItemPreview(); saveProfile(); }
    else writeColor(rerollPick(p, 'color', pickSource), true);
  }
  /**
   * Draws a new pick for every flagged field in `kinds` (when a match ends, or when the menu ball or blob is clicked). Returns true when something changed hands.
   * `matchOver`: the finished match stays on screen, so its blob colours are not touched; the next match start applies the new colour.
   */
  function rerollRandomPicks(kinds: readonly ('ball' | 'color')[] = ['ball', 'color'], opts: { matchOver?: boolean } = {}): boolean {
    const p = S.profile; if (!p) return false;
    const ball = kinds.includes('ball') && !!p.ballRandom, color = kinds.includes('color') && !!p.colorRandom;
    if (!ball && !color) return false;
    if (ball) p.ball = rerollPick(p, 'ball', pickSource);
    if (color) p.color = rerollPick(p, 'color', pickSource);
    saveProfile();
    if (color) {
      // Local 2P: side 0 may be another profile; only the active profile's own side takes its pick.
      if (opts.matchOver) { if (profileAt(0) === p) S.playerColor = p.color; }
      else { applyProfileToPlayer1(); applyColors(false); }
      refreshProfileButton();
    }
    return true;
  }
  /** A match that ends by quitting (not by game over, which already drew the next pick) used the profile's Random pick: draw the next one before the menu or bracket shows it (#577). Phases that never ran a match are listed; a new phase rerolls. */
  function rerollAfterQuit(): void {
    if (S.mode !== 'bots' && isMatchLive(S.match.phase)) rerollRandomPicks();
  }
  /** A pick drawn at game over left the menu blob in the finished match's colour: show the pick the next match uses. */
  function refreshMenuBlobColor(): void {
    if (S.profile?.colorRandom && profileAt(0) === S.profile) { applyProfileToPlayer1(); applyColors(false); }
  }
  function setProfileCountry(country: string): void { editProfile(p => { p.country = country; }); }
  function setProfileDevice(device: Profile['device']): void {
    setInputs(legacyInputs(device, d.ui.inputCapabilities()) ?? defaultInputs(d.ui.inputCapabilities()));
  }
  /** After the profile wears something new: the sound of every wardrobe equip (#2299), the menu figure at once, one save, then the colour's follow-ups. */
  function showWorn(color: boolean): void {
    uiSound('equip');
    clearItemPreview();
    saveProfile();
    if (color) refreshColor();
  }
  /** Inventory: wear an owned item. */
  function equipItem(id: string): void {
    const worn = S.profile && wearItem(S.profile, id);
    if (worn) showWorn(worn === 'color');
  }
  /** Wear set (#1282, #1974): every owned part of the set at once, other slots back to their default; saved at once like `equipItem`. */
  function equipSet(id: string): void {
    if (S.profile) showWorn(!!wearSet(S.profile, id).color);
  }
  function unequipSlot(slot: ItemSlot): void {
    if (!S.profile) return;
    equipSkin(app, S.profile, unequip(S.profile, slot)); saveProfile();
  }

  /** Inventory preview: only the menu figure, never saved. */
  function previewItems(ids: readonly string[]): void {
    const parts = ids.filter(id => !ballById(id) && !colorOfItem(id));
    if (S.profile && parts.length) previewSkin(app, S.profile, parts);
  }
  function clearItemPreview(): void { clearPreview(app, S.profile); }

  /** The player's own sets (#2687): the worn outfit goes into a slot, a slot is worn as a whole or only shown on the menu figure. */
  function saveOutfit(slot: number): void { if (S.profile) { outfits.saveOutfit(S.profile, slot); saveProfile(); } }
  function wearOutfit(slot: number): void { if (S.profile && outfits.wearOutfit(S.profile, slot)) showWorn(true); }
  function previewOutfit(slot: number): void { const saved = S.profile?.outfits?.[slot]; if (saved) previewWholeSkin(app, saved.skin); }

  /** Tiers reached this page session, for the pause-menu achievements order; memory only. */
  const recentUnlocks = createRecentUnlocks();
  /** Per-profile stats (live); a profile without a stored entry starts from defaults. */
  function statsOf(p: Profile): ProfileStats { return statsIn(S.stats, p.id); }
  /** Mutates the profile's stats, persists only that stats document and toasts tiers crossed by the mutation. */
  function mutateStats(p: Profile, withName: boolean, mutate: (st: ProfileStats) => void): void {
    const { unlocks } = mutateWithUnlocks({ stats: () => statsOf(p), owned: () => ownedCounts(p.inventory), name: p.name, withName }, st => {
      mutate(st);
      saveStatsOf(p.id);
    });
    announceUnlocks(p.id, unlocks);
  }
  const feedback = createProfileFeedback(S, recentUnlocks, d.ui, (id, u) => d.economy.unlockGold(id, u));
  const { announceUnlocks, announceRaritiesOpened, announceBookedRarities, notBooked, needsConnection } = feedback;

  /** Claim button (#1406): pays every open tier of `id` through the economy port and confirms with a toast. Tiers the payout crosses (lifetime gold) are announced like any other. */
  function claimAchievement(id: string, rewardTier?: number): number | Promise<number> {
    // An unknown achievement has no tier to pay (and no icon for its toast, #1715).
    const p = S.profile, ac = ACH.find(a => a.id === id); if (!p || !ac) return 0;
    return after(d.economy.claimTier(p, id, rewardTier), out => {
      if (out.kind === 'offline') { needsConnection(); return 0; }
      if (out.kind === 'none') return 0;
      // A live claim stops at the first tier the server did not book and says why; the tiers before it stay paid.
      if (out.stopped?.kind === 'offline') needsConnection(ac.name); else if (out.stopped) notBooked(ac.name);
      if (out.gold > 0) feedback.achievementClaimed(p.id, ac.ic, ac.name, out.gold);
      announceUnlocks(p.id, out.unlocks);
      refreshProfileButton();
      return out.gold;
    });
  }

  /**
   * Quest claim button (#1408): the quest service pays and saves through its own queue and toasts the gold; a lifetime-gold
   * tier the payout crosses is announced as after an achievement claim, only when the claim was saved (the service resolves 0 otherwise).
   */
  async function claimQuest(profileId: string, instanceId: string): Promise<number> {
    const p = profileById(profileId);
    const pending = d.economy.claimQuest(p, profileId, instanceId);
    const out = pending instanceof Promise ? await pending : pending;   // a local claim starts at once, as before
    if (out.kind === 'offline') { needsConnection(); return 0; }
    if (out.kind === 'not-booked') {
      feedback.questNotBooked(out.result);
      return 0;
    }
    if (!p) return out.claim();
    // Claims retain their starting ownership across the await, as before; unrelated purchases have their own announcements.
    const owned = ownedCounts(p.inventory);
    const { result: gold, unlocks } = await mutateWithUnlocks(
      { stats: () => statsOf(p), owned: () => owned, name: p.name, withName: false }, () => out.claim(), (gold: number) => gold > 0,
    );
    if (gold > 0) {
      announceUnlocks(p.id, unlocks);
      refreshProfileButton();
    }
    return gold;
  }

  /**
   * Shop purchase: deduct gold (or the server books it), add the item to the inventory, save profile AND stats, toast. The bought
   * item is worn, but only if its buyer is still the active profile when the answer comes (a live purchase answers later, #2576):
   * otherwise it stays unworn in the buyer's wardrobe and nothing changes on the active one.
   */
  function buyItem(id: string): boolean | Promise<boolean> {
    // The shop sells only known items.
    const p = S.profile, item = cosmeticById(id); if (!p || !item) return false;
    const feedbackFor = feedback.itemPurchase(id, item);
    return after(d.economy.buyItem(p, id), out => feedbackFor(p, out, () => { if (S.profile?.id === p.id && S.profile.inventory.includes(id)) equipItem(id); }));
  }
  /** Set purchase (#1282): one status check, the set price deducted once (or booked by the server), every missing part added, one save; feedback like `buyItem`. */
  function buySet(id: string): boolean | Promise<boolean> {
    const p = S.profile, set = cosmeticSetById(id); if (!p || !set) return false;
    const feedbackFor = feedback.setPurchase(id);
    return after(d.economy.buySet(p, set), out => feedbackFor(p, out));
  }

  /** The profile's XP; level and ring fill derive from it. */
  function xpOf(p: Profile): number { return shownEconomy(d.economy.view(p.id), statsOf(p)).xp; }

  function secret(key: string, n = 1): void {
    if (!S.profile) return;
    mutateStats(S.profile, false, st => bumpSecret(st, key, n));
  }

  /** The active profile's invite token for `hello`, made on first use; null without a profile. Never the profile id. */
  function inviteToken(): string | null {
    const p = S.profile; if (!p) return null;
    const st = statsOf(p);
    if (!st.inviteToken) { st.inviteToken = newId(mathRng) + newId(mathRng); saveStatsOf(p.id); }
    return st.inviteToken;
  }

  /** A guest that came through this profile's room link finished the handshake: counts once per guest hash. */
  function recordLinkJoin(hash: string): void {
    if (!S.profile) return;
    mutateStats(S.profile, false, st => addLinkJoin(st, hash));
  }

  /** The rules a game was played under: online the handshake's (as effective values), otherwise the local settings. */
  function playedMatch(): PlayedMatch { return { mode: S.mode, rules: ruleInputs(S), botLevel: effectiveBotLevel(S) }; }

  /** Whether the rules in play reach the standard target of their speed; a shorter custom target is a short match (#1048). */
  function fullMatchPlayed(): boolean { return fullMatchOf(ruleInputs(S)); }

  /** The counts of a match as its profiles are paid by them: in a team match the own touches and smashes stand for the side (#3327). */
  const ownCounts = (ms: MatchStats): MatchStats => seatView(ms, ruleInputs(S), 0).result;

  const settlement = createSettlement({
    session: S, repo, hour: () => new Date().getHours(), reportSave, saveProfile, announceUnlocks, announceRaritiesOpened, refreshProfileButton, economy: d.economy,
  });
  const matchSettlement = createMatchSettlement({
    session: S, repo, reportSave, settlement, playedSeats, forfeitFull: fullMatchPlayed,
    givenUpSeats: (giver, ms) => givenUpSeats(giver, ms),
    afterPlayed: (winner, ms) => settleQuestMatch(winner, ms),
    afterGivenUp: (giver, ms) => settleQuestGiveUp(giver, ms),
    afterDeparture: (departure, ms) => settleQuestDeparture(departure, ms),
    schedule: (ms, run) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); },
    now: () => performance.now(), announceUnsaved: feedback.resultNotSaved,
  });

  /** Settles an online end event of the game (forfeit, scored AFK end, counted departure); once per match. */
  const endMatch = (e: OnlineEvent): Promise<SettleOutcome> => matchSettlement.end(e);
  const trackOnlineStreak = () => { void matchSettlement.observe(); };
  /** Persist the local loss before leaving restores the previous mode and clears the match. */
  function recordLocalDeparture(): void { void matchSettlement.leaving(); }

  /** Credit only the unrecorded part: game over followed by End game must not count twice. Four bots of a team match (#3000) count nowhere. */
  function recordBotWatchTime(): void {
    if (S.mode !== 'bots' || offRecord(S) || !S.profile || match.phase === 'menu' || match.phase === 'tourney') return;
    const seconds = match.playSeconds - S.botWatchRecordedSeconds;
    if (seconds <= 0) return;
    mutateStats(S.profile, false, st => { st.botWatchSeconds += seconds; });
    S.botWatchRecordedSeconds = match.playSeconds;
  }

  /**
   * The profile's stored stats plus the running game, for the stats screen over a paused match; never stored, never synced,
   * no toast. Null (stored stats apply) unless an unfinished, not yet settled match of this profile is live (`matchLiveness`,
   * the same answer in every mode). The stats screen asks only when opened from the pause menu, so offline the match is paused
   * and online this side is in `paused-local`; a pause over the result is not live.
   */
  function runningStats(profileId: string): ProfileStats | null {
    if (!matchLiveness(S).live || matchSettlement.settled() || offRecord(S)) return null;   // a playtest counts nowhere (#2982)
    const side = ([0, 1] as const).find(i => profileAt(i)?.id === profileId);
    const st = S.stats[profileId];
    if (side === undefined || !st) return null;
    return previewRunningGame(st, side, { ...match, stats: ownCounts(match.stats) }, S.pausedFrom);
  }

  /** A verified finished win is a lower bound, as on the server; no second match settlement or reward. */
  function recordVerifiedCareerWin(profileId: string, opponentId: string): boolean {
    const p = profileById(profileId), index = careerIndex(opponentId);
    if (!p || index < 0) return false;
    const st = statsOf(p), step = Math.max(st.careerStep ?? 0, index + 1);
    if (step === (st.careerStep ?? 0)) return false;
    st.careerStep = step;
    saveStatsOf(profileId);
    return true;
  }

  /** Wins of a Bonus Run (#2976), noted after each of them: the most in one run stays. */
  function recordRunBest(wins: number): void {
    const p = S.profile;
    if (!p) return;
    if (recordRunBestIn(statsOf(p), wins)) saveStatsOf(p.id);
  }

  /** The career opponent of the running bot match (#1725) for the human's settlement; nothing outside a career match. */
  function careerOf(): CareerContext | undefined {
    const o = careerMatch(S);
    return o ? { career: o.id, careerName: t(o.nameKey), ...(d.economy.careerGoldOnServer() ? { careerGold: false, careerProgress: false } : {}) } : undefined;
  }

  function recordProfileGame(winIdx: number, ms: MatchStats, unpaid = false): void {
    if (S.mode === 'bots') {
      recordBotWatchTime();
      S.lastAwards = [null, null];
      return;
    }
    void matchSettlement.end({ kind: 'played', winner: winIdx as Side, stats: ms, unpaid });   // a second delivery of the same match pays and counts nothing
  }

  /** A local give-up settles like a played finish, once per match (#2410); `unpaid` as for a played bot match. */
  function recordGiveUp(giver: Side | null, ms: MatchStats, unpaid = false): void {
    void matchSettlement.end({ kind: 'giveup', giver, stats: ms, unpaid });
  }

  /**
   * The seats of a local give-up (#2410): every side gets `giveUpBase` (what was played, no flat game
   * amount, no win extras), the tournament's staying player too. Nothing is paid when no point was
   * played. Statistics count only a bot match; two players and a tournament change none (decision 1). A side with no profile has no seat.
   */
  function givenUpSeats(giver: Side | null, all: MatchStats): SeatResult[] {
    const ms = ownCounts(all), played = playedMatch(), rules = played.rules, winner: Side = giver === 1 ? 0 : 1;
    const end: EarlyEnd = { sets: [match.sets[0], match.sets[1]], setScores: match.setScores, score: match.score, smashes: [ms.smashes[0], ms.smashes[1]] };
    const open: readonly [number, number] = atSetBreak(end) ? [0, 0] : match.score;
    const result = matchResultOf({ winner, state: match, stats: ms }, played), full = fullMatchPlayed(), idle = idleSides(played.rules, { seen: S.inputSeen });
    const seats: SeatResult[] = [];
    for (const side of [0, 1] as const) {
      const p = profileAt(side); if (!p) continue;
      const base: Award = idle[side] ? { gold: 0, xp: 0 }
        : giveUpBase(end, side, rules, payModeOf(played), played.botLevel, open);
      seats.push({ p, side, input: { kind: 'giveup', giver, result, base, full, counted: S.mode === 'bot' } });
    }
    return seats;
  }

  /** The seats of a played finish: each side's profile with its award (the settlement claims the match first). */
  function playedSeats(winIdx: Side, ms: MatchStats): SeatResult[] {
    const finished = { winner: winIdx, state: match, stats: ownCounts(ms) }, played = playedMatch();
    const result = matchResultOf(finished, played);
    const profiles = [profileAt(0), profileAt(1)] as const;
    const full = fullMatchPlayed();
    const awards = gameAwards(gameResultOf(finished, played), [!!profiles[0], !!profiles[1]], idleSides(played.rules, { seen: S.inputSeen }));
    const seats: SeatResult[] = [];
    for (const side of [0, 1] as const) {
      const p = profiles[side], base = awards[side]; if (!p || !base) continue;
      const career = side === 0 ? careerOf() : undefined;
      seats.push({ p, side, input: { kind: 'game', result, base, full, ...(career ? { career } : {}) } });
    }
    return seats;
  }

  // ---------- Tournament ----------
  function tourRecord(winIdx: number, ms: MatchStats, givenUp = false): void {
    recordResult(tour, { winIdx: winIdx as 0 | 1, score: match.score, points: matchPoints(match), sets: match.sets, setsMode: effSets(ruleInputs(S)), stats: ms, ...(givenUp ? { givenUp } : {}) });
    if (tour.stage === 'done') {
      // #1667 D1: a run whose rules pay no podium raises no tournament win (the `tours` achievements read only that count).
      const first = podiumFirst(tour), awards = tournamentAwards(tour);
      tour.players.forEach((pl, i) => { const p = profileById(pl.profileId); if (!p) return; mutateStats(p, true, st => { recordTournament(st, first === i); d.economy.settle(p, st, () => applyAward(st, awards[i])); }); });
    }
  }

  /** The profile operations the UI reaches through the context (UiContext.profileActions). */
  const profileActions = {
    setInputs, setName: setProfileName, setCountry: setProfileCountry,
    draft: profileDraft, create: newProfile, switchTo: switchProfile, deleteActive: deleteActiveProfile, createFromDraft: createProfile,
    equip: equipItem, equipRandom, unequip: unequipSlot, preview: previewItems, clearPreview: clearItemPreview, refreshButton: refreshProfileButton,
    claimAchievement,
  };

  return {
    inputSelection, effectiveSelection, setInputs, profileById, refreshProfileButton, announceBookedRarities, newProfile, switchProfile, deleteActiveProfile, createProfile, profileAt,
    applyCoopProfiles, applyProfileToPlayer1, setProfileName, setProfileColor, equipRandom, rerollRandomPicks, rerollAfterQuit,
    refreshMenuBlobColor, setProfileCountry, setProfileDevice,
    equipItem, equipSet, saveOutfit, wearOutfit, previewOutfit, recentUnlocks, buyItem, buySet, claimAchievement, claimQuest, xpOf, secret, inviteToken, recordLinkJoin, endMatch,
    recordVerifiedCareerWin, recordRunBest, trackOnlineStreak, heldStreak: matchSettlement.heldStreak, recordLocalDeparture, recordBotWatchTime, runningStats, recordProfileGame, recordGiveUp, tourRecord, profileActions,
  };
}
