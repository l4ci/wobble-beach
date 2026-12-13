import { effectiveBotLevel } from '../game/weekly-event';
import { careerIndex } from '../data/career';
import { careerMatch } from '../game/career';
import { BALL_EQUIPMENT_VERSION, DEFAULT_BALL, ballById } from '../data/balls';
import { FREE_COLORS, fallbackColor } from '../data/colors';
import { raritiesOpened } from '../profile/settle';
import type { Rarity } from '../data/rarity';
import { ownedColors } from '../profile/colors';
import { defaultInputs, effectiveInputs, inputKey, legacyInputs, preferredInputs, reduceInputs, type InputSelection } from '../profile/input-selection';
import { recordResult } from '../tournament/run';
import { randomName } from '../data/names';
import { mathRng } from '../sim/rng';
import type { MatchStats } from '../sim/types';
import { newId, newProfileStats, statsIn, freeColor as pickFreeColor } from '../profile/model';
import { mutateWithUnlocks, type AchievementUnlock } from '../profile/achievements';
import { createRecentUnlocks } from '../profile/recent-unlocks';
import { bumpSecret, recordLinkJoin as addLinkJoin, recordTournament } from '../profile/stats';
import { gameResultOf, matchResultOf, type PlayedMatch } from '../profile/canonical-match';
import { previewRunningGame } from '../profile/preview';
import { itemLabel } from '../ui/item-label';
import { applyAward, fullMatchOf, gameAwards, levelFor, shownEconomy } from '../profile/economy';
import { podiumFirst, tournamentAwards } from '../profile/tournament-awards';
import { normProfile as decodeProfile } from '../storage/profile-codec';
import { visibleFeatures } from '../profile/features';
import type { Profile, ProfileRef, ProfileStats } from '../config/types';
import type { OnboardDraft } from '../ui/screens/onboarding';
import type { ProfileActions } from '../ui/context';
import { localInputCapabilities } from '../ui/device';
import { toast, type GainIconId } from '../ui/components/toast';
import { SETS_ICON, categoryIcon } from '../ui/cosmetic-tiles';
import { categoryOfItem } from '../profile/categories';
import { unlockToastNote } from '../ui/components/achievement-row';
import { t } from '../i18n';
import { cosmeticSetKey } from '../ui/text-keys';
import { updateProfileButton } from '../ui/screens/profile';
import { assignMenuSkins, clearPreview, equipSkin, previewSkin } from '../game/skins';
import { ruleInputs } from '../game/session';
import { departureCounts, onlineProfileAt } from '../game/online-match';
import { matchLiveness } from '../game/match-liveness';
import { createFxRng } from './fx-rng';
import { equip, equipBall, equipSet as equipSetParts, rerollPick, unequip } from '../profile/inventory';
import { colorOfItem, cosmeticById, type ItemSlot } from '../data/items';
import { ACH, ownedCounts } from '../data/achievements';
import { cosmeticSetById } from '../data/cosmetic-sets';
import type { ColorName } from '../data/colors';
import { evidenceOf } from '../game/online-terminal';
import { createAfkSettlement } from './afk-settlement';
import { createSettlement, type CareerContext, type SeatResult } from './settlement';
import { refusalMessage } from './purchase-refusal';
import { isMatchLive, isMatchPresent } from '../sim/phase-class';
import type { BuyOutcome, EconomyPort, NotBooked } from './economy-port';
import type { Host } from './host';
import type { Persistence } from './persistence';
import type { Quests } from './quests';
import { uiSound } from '../audio/ui-sounds';

// legacy: decodeProfile returns null for garbage, but every caller here passes a well-formed object
const normProfile = (p: unknown): Profile => decodeProfile(p, () => newId(mathRng)) as Profile;
export const freeColor = (exclude: readonly string[], pool?: readonly ColorName[]) => pickFreeColor(exclude, mathRng, pool);
/** Maps a result that is a promise only when the server answers; a local one stays synchronous. */
const after = <T, R>(x: T | Promise<T>, f: (x: T) => R): R | Promise<R> => (x instanceof Promise ? x.then(f) : f(x));
export interface ProfileCloseInputs { pendingDestination: boolean; hasProfile: boolean; settingsTarget: boolean; }

export interface ProfileServiceDeps {
  host: Pick<Host, 'app' | 'repo' | 'applyColors' | 'twoHumans'>;
  persistence: Pick<Persistence, 'reportSave' | 'saveProfile' | 'saveStatsOf'>;
  quests: Pick<Quests, 'activateQuestProfile' | 'settleQuestMatch'> & { quests: Pick<Quests['quests'], 'claim'> };
  /** Called after every profile save (rename, country, switch, create, delete); the public board entry follows from it. */
  boardChanged?: () => void;
  /** The profile is gone from this device: results queued for it have no profile to book to (#1346). */
  profileDeleted?: (profileId: string) => void;
  /** Every money command and who owns the numbers (#1600): the client, or the server's economy (#1346). */
  economy: EconomyPort;
}

export type ProfileService = ReturnType<typeof createProfileService>;

/** The items a level milestone grants (levels 5, 10, 15, 20). */

/** Profile, stats and achievement operations on the host's session. */
export function createProfileService(d: ProfileServiceDeps) {
  const { app, repo, applyColors, twoHumans } = d.host;
  const S = app.session;
  const { devs, playerNames, tour, match } = S;
  const { reportSave, saveStatsOf } = d.persistence;
  const saveProfile = (): void => { d.persistence.saveProfile(); d.boardChanged?.(); };
  const { activateQuestProfile, settleQuestMatch } = d.quests;
  // ---------- Profile, stats, achievements ----------
  // Profile state (S.profile = active profile, S.profiles = all, S.coopProf = profile ids per side) lives in app.session
  function inputSelection(id: string | null = S.profile?.id ?? null): InputSelection {
    const prefs = S.inputPreferences;
    if (prefs.version === 0 && !prefs.choices[inputKey(id)] && !prefs.deleted.includes(inputKey(id))) {
      const legacy = legacyInputs(profileById(id)?.device, localInputCapabilities());
      if (legacy) return reduceInputs(legacy, localInputCapabilities());
    }
    return preferredInputs(prefs, id, localInputCapabilities());
  }
  function setInputs(selection: InputSelection, id: string | null = S.profile?.id ?? null): void {
    const choice = selection.length === 1 ? [...selection] : reduceInputs(selection, localInputCapabilities()); // one device per identity, whatever the caller passes
    S.inputPreferences.choices[inputKey(id)] = choice;
    reportSave(repo.setInputSelection(id, choice));
    if (!twoHumans()) devs[0] = effectiveInputs(inputSelection(), localInputCapabilities(), app.ui.tiltDenied)[0];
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
    updateProfileButton(S.profile, S.profile && visibleFeatures(S).progression ? xpOf(S.profile) : null);
  }
  function newProfile(): Profile {
    const np = normProfile({ name: randomName(Math.random), color: freeColor(S.profiles.map(q => q.color), FREE_COLORS), ball: DEFAULT_BALL, ballEquipmentVersion: BALL_EQUIPMENT_VERSION, country: (S.profile as Profile).country });
    S.profiles.push(np); S.stats[np.id] = newProfileStats(); setActiveProfile(np); return np;
  }
  function switchProfile(id: string): void { setActiveProfile(profileById(id)); }
  function deleteActiveProfile(): Profile {
    const gone = S.profile as Profile; S.profiles = S.profiles.filter(p => p !== gone);
    delete S.inputPreferences.choices[inputKey(gone.id)]; delete S.inputPreferences.recovery[inputKey(gone.id)];
    if (!S.inputPreferences.deleted.includes(inputKey(gone.id))) S.inputPreferences.deleted.push(inputKey(gone.id));
    reportSave(repo.deleteInputSelection(gone.id));
    delete S.stats[gone.id]; reportSave(repo.deleteStats(gone.id));
    d.profileDeleted?.(gone.id);
    S.coopProf = S.coopProf.map(id => id === gone.id ? null : id) as typeof S.coopProf;
    setActiveProfile(S.profiles[0] ?? null); return gone;
  }
  // Onboarding done: create and activate the profile (the screen switches the view)
  function createProfile(d: OnboardDraft): Profile {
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
  function applyProfileToPlayer1(): void {
    // Menu only: in a paused game this would overwrite the skins of both sides.
    if (S.match.phase === 'menu') assignMenuSkins(app, S.profile);
    if (!S.profile) return;
    playerNames[0] = S.profile.name; S.playerColor = S.profile.color;
    if (!twoHumans()) devs[0] = effectiveInputs(inputSelection(), localInputCapabilities(), app.ui.tiltDenied)[0];   // single human: 'auto' (all devices) stays valid, applyModeDefaults concretizes it for two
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
  /** Writes the colour; `random` keeps (true) or clears (false) the Random flag. Runs the follow-ups: the wardrobe sets colours too, outside the editor's close refresh. */
  function writeColor(color: Profile['color'], random: boolean): void {
    editProfile(p => { p.color = color; if (random) p.colorRandom = true; else delete p.colorRandom; }, () => { applyProfileToPlayer1(); applyColors(false); refreshProfileButton(); });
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
  /** Where a profile Close goes, in rule order: a deferred link destination, onboarding, Settings (a Settings target or a live match), else the profile's opener. */
  function profileCloseTarget(c: ProfileCloseInputs): 'destination' | 'onboarding' | 'settings' | 'opener' {
    if (c.pendingDestination) return 'destination';
    if (!c.hasProfile) return 'onboarding';
    return c.settingsTarget || S.match.phase !== 'menu' ? 'settings' : 'opener';
  }
  /** True while a profile Close ends in the profile's own opener: no link, profile present, no Settings target, menu phase. */
  function profileClosesToMenuOpener(c: ProfileCloseInputs): boolean {
    return profileCloseTarget(c) === 'opener';
  }
  /** An account link (login, deletion) opens Settings first unless the menu or bracket already shows; a live or finished match needs it as the way back. */
  function accountLinkShowsSettings(): boolean {
    return !S.attract && isMatchPresent(S.match.phase);   // the attract match (#1240) is no match to return to
  }
  function setProfileCountry(country: string): void { editProfile(p => { p.country = country; }); }
  function setProfileDevice(device: Profile['device']): void {
    setInputs(legacyInputs(device, localInputCapabilities()) ?? defaultInputs(localInputCapabilities()));
  }
  /** Inventory: equip an item or clear a slot; the menu figure changes at once, then the profile is saved. */
  function equipItem(id: string): void {
    if (!S.profile) return;
    const color = colorOfItem(id);
    if (color) { if (S.profile.inventory.includes(id)) { setProfileColor(color); uiSound('equip'); } return; }
    uiSound('equip');   // every wardrobe equip passes here and through equipSet (#2299)
    if (ballById(id)) { S.profile.ball = equipBall(S.profile, id); delete S.profile.ballRandom; clearItemPreview(); }
    else equipSkin(app, S.profile, equip(S.profile, id));
    saveProfile();
  }
  /** Wear set (#1282, #1974): every owned part of the set at once, other slots back to their default; saved at once like `equipItem`. */
  function equipSet(id: string): void {
    if (!S.profile) return;
    const loadout = equipSetParts(S.profile, id);
    uiSound('equip');
    equipSkin(app, S.profile, loadout.skin);
    if (loadout.ball) { S.profile.ball = equipBall(S.profile, loadout.ball); delete S.profile.ballRandom; }
    if (loadout.color) writeColor(loadout.color, false);
    else saveProfile();
  }
  function unequipSlot(slot: ItemSlot): void {
    if (!S.profile) return;
    equipSkin(app, S.profile, unequip(S.profile, slot)); saveProfile();
  }

  /** Inventory preview: only the menu figure, never saved. */
  function previewItem(id: string): void { if (S.profile && !ballById(id)) previewSkin(app, S.profile, id); }
  function clearItemPreview(): void { clearPreview(app, S.profile); }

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
  /** Purist mode: achievements still count, only the toast is dropped; the display (`show`) decides whether it appears. */
  /** Tiers reached this page session, for the pause-menu achievements order; memory only. */
  const recentUnlocks = createRecentUnlocks();
  function announceUnlocks(profileId: string, unlocks: readonly AchievementUnlock[]): void {
    recentUnlocks.record(profileId, unlocks.map(u => u.id));
    const show = () => visibleFeatures(S).achievements;
    // A paying tier names its reward (#1406); the text is read when the toast fires, so purist mode drops it then.
    for (const u of unlocks) setTimeout(() => toast({ gain: u.icon, title: u.title, sub: u.sub, note: unlockToastNote(visibleFeatures(S).progression ? u.gold : 0), show, merge: { kind: `achievement-unlock:${profileId}` } }), 600);
  }

  function announceRaritiesOpened(profileId: string, rarities: readonly Rarity[]): void {
    const show = () => visibleFeatures(S).progression;
    for (const rarity of rarities) setTimeout(() => toast({
      gain: SETS_ICON, title: t('rarity.unlocked', { name: t(`rarity.${rarity}`) }), sub: '', show,
      merge: { kind: `rarity-unlock:${profileId}:${rarity}` },
    }), 600);
  }
  /** A confirmed server match booking: its cached economy, never the frozen local XP. */
  function announceBookedRarities(profileId: string, xpBefore: number, xpAfter: number): void {
    announceRaritiesOpened(profileId, raritiesOpened(levelFor(xpBefore), levelFor(xpAfter)));
  }

  /** A command the server did not book, as the player reads it. Gold stays as it was. */
  function notBooked(sub: string, title = t('screens.shop.notBooked')): void {
    toast({ notice: 'mark:warning', title, sub, show: () => visibleFeatures(S).inventory });
  }
  const needsConnection = (sub = ''): void => notBooked(sub, t('screens.shop.needsConnection'));

  /** Claim button (#1406): pays every open tier of `id` through the economy port and confirms with a toast. Tiers the payout crosses (lifetime gold) are announced like any other. */
  function claimAchievement(id: string, rewardTier?: number): number | Promise<number> {
    // An unknown achievement has no tier to pay (and no icon for its toast, #1715).
    const p = S.profile, ac = ACH.find(a => a.id === id); if (!p || !ac) return 0;
    return after(d.economy.claimTier(p, id, rewardTier), out => {
      if (out.kind === 'offline') { needsConnection(); return 0; }
      if (out.kind === 'none') return 0;
      // A live claim stops at the first tier the server did not book and says why; the tiers before it stay paid.
      if (out.stopped?.kind === 'offline') needsConnection(ac.name); else if (out.stopped) notBooked(ac.name);
      if (out.gold > 0) toast({ gain: ac.ic, title: t('screens.ach.claimedTitle', { gold: out.gold }), sub: ac.name, show: () => visibleFeatures(S).achievements, sound: 'gold', merge: { kind: `gold-credit:${p.id}`, amount: out.gold, title: gold => t('screens.ach.claimedTitle', { gold }) } });
      announceUnlocks(p.id, out.unlocks);
      refreshProfileButton();
      return out.gold;
    });
  }

  /**
   * The text of a refused quest claim (#1549 AC-3): each refusal says why; `unfinished` and an ended period are facts, so neither
   * asks to try again. An unknown answer reads as `other`, which may.
   */
  const questRefusal = (error: string) =>
    error === 'unfinished' ? 'quests.refused.unfinished' : error === 'unknown-quest' ? 'quests.refused.ended'
      : error === 'unknown-profile' ? 'quests.refused.profile' : 'quests.refused.other';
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
      const res = out.result;
      if (res.kind === 'offline') needsConnection(); else if (res.kind === 'refused') notBooked('', t(questRefusal(res.error))); else notBooked('');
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
   * The message of a purchase that did not happen, the same for an item and a set (#1523): a refusal of the local check (`buy`/`buySet`
   * would throw there) and one of the server read alike (#1987); offline needs a connection, any other unbooked answer reads as not booked.
   */
  function shopNotBooked(res: NotBooked, sub: string): void {
    if (res.kind === 'offline') needsConnection(sub);
    else notBooked(sub, refusalMessage(res.kind === 'refused' ? res.error : '', res.kind === 'refused' ? res.level : undefined));
  }
  /** The player's feedback of a purchase, the same for an item and a set: tiers the write crossed, then the refusal or the confirmation with the icon of what was bought (`gain`, #1715). */
  function purchaseFeedback(p: Profile, out: BuyOutcome, sub: string, gain: GainIconId, bought?: () => void): boolean {
    if (out.kind === 'offline') { needsConnection(sub); return false; }
    announceUnlocks(p.id, out.unlocks);
    if (out.kind === 'refused') { notBooked(sub, refusalMessage(out.status.kind, out.status.kind === 'level' ? out.status.level : undefined)); return false; }
    if (out.kind === 'not-booked') { shopNotBooked(out.result, sub); return false; }
    bought?.();
    uiSound('purchase');   // refusals above sound through their warning toast (#2299)
    toast({ gain, title: t('screens.shop.toastBought'), sub, show: () => visibleFeatures(S).inventory, merge: { kind: `purchase:${p.id}` } });
    return true;
  }
  /** Shop purchase: deduct gold (or the server books it), add the item to the inventory, save profile AND stats, toast. A bought colour is worn. */
  function buyItem(id: string): boolean | Promise<boolean> {
    // The shop sells only known items; the toast shows the icon of the item's category (#1715).
    const p = S.profile, item = cosmeticById(id); if (!p || !item) return false;
    const sub = itemLabel(id);
    return after(d.economy.buyItem(p, id), out => purchaseFeedback(p, out, sub, categoryIcon(categoryOfItem(item)), () => { if (colorOfItem(id)) equipItem(id); }));
  }
  /** Set purchase (#1282): one status check, the set price deducted once (or booked by the server), every missing part added, one save; feedback like `buyItem`. */
  function buySet(id: string): boolean | Promise<boolean> {
    const p = S.profile, set = cosmeticSetById(id); if (!p || !set) return false;
    const name = t(cosmeticSetKey(id));
    return after(d.economy.buySet(p, set), out => purchaseFeedback(p, out, name, SETS_ICON));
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

  const settlement = createSettlement({
    session: S, repo, hour: () => new Date().getHours(), reportSave, saveProfile, announceUnlocks, announceRaritiesOpened, refreshProfileButton, economy: d.economy,
  });
  const afkSettlement = createAfkSettlement({
    session: S, repo, reportSave, settlement,
    schedule: (ms, run) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); },
  });

  /** Records an agreed online forfeit; the game consumes the terminal result exactly once. */
  function recordProfileForfeit(winIdx: number): void {
    if (S.mode !== 'online' || (winIdx !== 0 && winIdx !== 1)) return;
    const side = S.online.side, p = onlineProfileAt(S, side);
    if (!p || !afkSettlement.claim()) return;
    settlement.settle([{ p, side, input: { kind: 'forfeit', winner: winIdx, full: fullMatchPlayed() } }]).publish();
  }

  /** Records scored AFK and departure results through the shared settlement/retry service. */
  const recordProfileOnlineResult: typeof afkSettlement.record = outcome => afkSettlement.record(outcome);

  const trackOnlineStreak = () => { void afkSettlement.track(); };
  /** Persist the local loss before leaving restores the previous mode and clears the match. */
  function recordLocalDeparture(): void {
    void afkSettlement.track();
    if (S.mode !== 'online' || !matchLiveness(S).live) return;
    if (!departureCounts(S.online, match, 'quit')) return;
    void afkSettlement.record({ kind: 'departure', id: `${S.online.seed}:departure`, winner: S.online.side === 0 ? 1 : 0, evidence: evidenceOf(match) });
  }

  /** Credit only the unrecorded part: game over followed by End game must not count twice. */
  function recordBotWatchTime(): void {
    if (S.mode !== 'bots' || !S.profile || match.phase === 'menu' || match.phase === 'tourney') return;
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
    if (!matchLiveness(S).live || afkSettlement.isSettled()) return null;
    const side = ([0, 1] as const).find(i => profileAt(i)?.id === profileId);
    const st = S.stats[profileId];
    if (side === undefined || !st) return null;
    return previewRunningGame(st, side, match, S.pausedFrom);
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

  /** The career opponent of the running bot match (#1725) for the human's settlement; nothing outside a career match. */
  function careerOf(): CareerContext | undefined {
    const o = careerMatch(S);
    return o ? { career: o.id, careerName: t(o.nameKey), ...(d.economy.careerGoldOnServer() ? { careerGold: false, careerProgress: false } : {}) } : undefined;
  }

  function recordProfileGame(winIdx: number, ms: MatchStats): void {
    if (S.mode === 'bots') {
      recordBotWatchTime();
      S.lastAwards = [null, null];
      return;
    }
    if (!afkSettlement.claim()) return;   // a second delivery of the same match pays and counts nothing
    const finished = { winner: winIdx as 0 | 1, state: match, stats: ms }, played = playedMatch();
    const result = matchResultOf(finished, played);
    const profiles = [profileAt(0), profileAt(1)] as const;
    const full = fullMatchPlayed();
    const idle: [boolean, boolean] = S.mode === '2p' ? [!S.inputSeen[0], !S.inputSeen[1]] : [false, false];   // local two-player: a side that never sent input earns nothing (#1048)
    const awards = gameAwards(gameResultOf(finished, played), [!!profiles[0], !!profiles[1]], idle);
    const seats: SeatResult[] = [];
    for (const side of [0, 1] as const) {
      const p = profiles[side], base = awards[side]; if (!p || !base) continue;
      const career = side === 0 ? careerOf() : undefined;
      seats.push({ p, side, input: { kind: 'game', result, base, full, ...(career ? { career } : {}) } });
    }
    settlement.settle(seats).publish();
    settleQuestMatch(winIdx as 0 | 1, ms);
  }

  // ---------- Tournament ----------
  function tourRecord(winIdx: number, ms: MatchStats): void {
    recordResult(tour, { winIdx: winIdx as 0 | 1, score: match.score, sets: match.sets, setsMode: S.setsMode, stats: ms });
    if (tour.stage === 'done') {
      // #1667 D1: a run whose rules pay no podium raises no tournament win (the `tours` achievements read only that count).
      const first = podiumFirst(tour), awards = tournamentAwards(tour);
      tour.players.forEach((pl, i) => { const p = profileById(pl.profileId); if (!p) return; mutateStats(p, true, st => { recordTournament(st, first === i); d.economy.settle(p, st, () => applyAward(st, awards[i])); }); });
    }
  }

  /** The profile operations the UI reaches through the context (UiContext.profileActions). */
  const profileActions: ProfileActions = {
    setInputs, setName: setProfileName, setColor: setProfileColor, setCountry: setProfileCountry, setDevice: setProfileDevice,
    create: newProfile, switchTo: switchProfile, deleteActive: deleteActiveProfile, createFromDraft: createProfile,
    equip: equipItem, equipRandom, unequip: unequipSlot, preview: previewItem, clearPreview: clearItemPreview, refreshButton: refreshProfileButton,
    claimAchievement,
  };

  return {
    inputSelection, setInputs, profileById, refreshProfileButton, announceBookedRarities, newProfile, switchProfile, deleteActiveProfile, createProfile, profileAt,
    applyCoopProfiles, applyProfileToPlayer1, setProfileName, setProfileColor, equipRandom, rerollRandomPicks, rerollAfterQuit,
    refreshMenuBlobColor, profileCloseTarget, profileClosesToMenuOpener, accountLinkShowsSettings, setProfileCountry, setProfileDevice,
    equipItem, equipSet, recentUnlocks, buyItem, buySet, claimAchievement, claimQuest, xpOf, secret, inviteToken, recordLinkJoin, recordProfileForfeit, recordProfileOnlineResult,
    recordVerifiedCareerWin, trackOnlineStreak, recordLocalDeparture, recordBotWatchTime, runningStats, recordProfileGame, tourRecord, profileActions,
  };
}
