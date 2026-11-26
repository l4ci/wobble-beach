import { effectiveBotLevel } from '../game/weekly-event';
import { itemSeasons } from './seasons';
import { BALL_EQUIPMENT_VERSION, DEFAULT_BALL, ballById } from '../data/balls';
import { FREE_COLORS, fallbackColor } from '../data/colors';
import { ownedColors } from '../profile/colors';
import { defaultInputs, effectiveInputs, inputKey, legacyInputs, preferredInputs, reduceInputs, type InputSelection } from '../profile/input-selection';
import { podium } from '../tournament/bracket';
import { recordResult } from '../tournament/run';
import { randomName } from '../data/names';
import { mathRng } from '../sim/rng';
import type { MatchStats } from '../sim/types';
import { newId, newProfileStats, freeColor as pickFreeColor } from '../profile/model';
import { achTier, achTierGold, claimAchievement as payAchievement, mutateWithUnlocks, type AchievementUnlock } from '../profile/achievements';
import { createRecentUnlocks } from '../profile/recent-unlocks';
import { bumpSecret, recordLinkJoin as addLinkJoin, recordTournament } from '../profile/stats';
import { settleGame } from '../profile/settle';
import { gameResultOf, matchResultOf, type PlayedMatch } from '../profile/canonical-match';
import { previewRunningGame } from '../profile/preview';
import { buy, buySet as buySetParts, buyStatus, setBuyStatus, type BuyStatus } from '../profile/shop';
import { itemLabel } from '../ui/item-label';
import { applyAward, fullMatchOf, gameAwards, type GameAwardView } from '../profile/economy';
import { tournamentAwards } from '../profile/tournament-awards';
import { normProfile as decodeProfile } from '../storage/profile-codec';
import { visibleFeatures } from '../profile/features';
import type { Profile, ProfileRef, ProfileStats } from '../config/types';
import type { OnboardDraft } from '../ui/screens/onboarding';
import type { ProfileActions } from '../ui/context';
import { localInputCapabilities } from '../ui/device';
import { toast } from '../ui/components/toast';
import { unlockToastNote } from '../ui/components/achievement-row';
import { t } from '../i18n';
import { cosmeticSetKey, seasonKey } from '../ui/text-keys';
import { updateProfileButton } from '../ui/screens/profile';
import { assignMenuSkins, clearPreview, equipSkin, previewSkin } from '../game/skins';
import { ruleInputs } from '../game/session';
import { departureCounts, onlineProfileAt } from '../game/online-match';
import { matchLiveness } from '../game/match-liveness';
import { createFxRng } from './fx-rng';
import { equip, equipBall, equipSet as equipSetParts, rerollPick, unequip } from '../profile/inventory';
import { colorOfItem, type ItemSlot } from '../data/items';
import { ACH, ownedCounts } from '../data/achievements';
import { MILESTONE_ITEMS } from '../data/level-rewards';
import { cosmeticSetById } from '../data/cosmetic-sets';
import type { ColorName } from '../data/colors';
import { evidenceOf } from '../game/online-terminal';
import { createAfkSettlement } from './afk-settlement';
import { isMatchLive, isMatchPresent } from '../sim/phase-class';
import type { CommandResult, EconomyCommand, EconomyMode } from './economy-service';
import type { Host } from './host';
import type { Persistence } from './persistence';
import type { Quests } from './quests';

// legacy: decodeProfile returns null for garbage, but every caller here passes a well-formed object
const normProfile = (p: unknown): Profile => decodeProfile(p, () => newId(mathRng)) as Profile;
export const freeColor = (exclude: readonly string[], pool?: readonly ColorName[]) => pickFreeColor(exclude, mathRng, pool);
export interface ProfileCloseInputs { pendingDestination: boolean; hasProfile: boolean; settingsTarget: boolean; }

export interface ProfileServiceDeps {
  host: Pick<Host, 'app' | 'repo' | 'applyColors' | 'twoHumans'>;
  persistence: Pick<Persistence, 'reportSave' | 'saveProfile' | 'saveStatsOf'>;
  quests: Pick<Quests, 'activateQuestProfile' | 'settleQuestMatch'> & { quests: Pick<Quests['quests'], 'claim'> };
  /** Called after every profile save (rename, country, switch, create, delete); the public board entry follows from it. */
  boardChanged?: () => void;
  /** The profile is gone from this device: results queued for it have no profile to book to (#1346). */
  profileDeleted?: (profileId: string) => void;
  /** The server's economy (#1346): while `live(profileId)` holds, no client path sets that profile's gold, XP or inventory. */
  economy?: {
    live(profileId: string): boolean;
    /** The booked XP of a live profile; null when none is cached. */
    xp?(profileId: string): number | null;
    /** A profile became the active one: its economy is read again. */
    activated?(profileId: string): void;
    /** `local` without a live view; `offline` while the server cannot be reached. Absent: `live` decides. */
    mode?(profileId: string): EconomyMode;
    /** Sends one shop or claim command to the server (#1346 slice 4). */
    command?(cmd: EconomyCommand): Promise<CommandResult>;
    /** The server's gold and owned items of a live profile; null when none is cached. */
    view?(profileId: string): { gold: number; owned: readonly string[] } | null;
  };
}

export type ProfileService = ReturnType<typeof createProfileService>;

/** The items a level milestone grants (levels 5, 10, 15, 20). */
const MILESTONE_IDS: ReadonlySet<string> = new Set(Object.values(MILESTONE_ITEMS));

/** Profile, stats and achievement operations on the host's session. */
export function createProfileService(d: ProfileServiceDeps) {
  const { app, repo, applyColors, twoHumans } = d.host;
  const S = app.session;
  const { devs, playerNames, tour, match } = S;
  const { reportSave, saveStatsOf } = d.persistence;
  const saveProfile = (): void => { d.persistence.saveProfile(); d.boardChanged?.(); };
  const { activateQuestProfile, settleQuestMatch } = d.quests;
  /**
   * Award guard (#1346): while the server's economy is live for `p`, a settlement still counts games, wins, points and achievement
   * progress, but gold, XP and the inventory stay as they were: the server's ledger is the only writer of those numbers.
   */
  function keepServerEconomy<T>(p: Profile, st: ProfileStats, run: () => T): T {
    if (!d.economy?.live(p.id)) return run();
    const { gold, xp } = st, inventory = [...p.inventory];
    const out = run();
    // The milestone items it just granted stay (maintainer decision on #1529, option b): the server keeps a sent one up to its level.
    const granted = p.inventory.filter(id => MILESTONE_IDS.has(id) && !inventory.includes(id));
    st.gold = gold; st.xp = xp; p.inventory.splice(0, p.inventory.length, ...inventory, ...granted);
    return out;
  }
  /** Who owns the numbers of `p` (#1346 slice 4): the client (`local`), or the server (`live`, `offline` when it cannot be reached). */
  const modeOf = (p: Profile): EconomyMode => d.economy?.mode?.(p.id) ?? (d.economy?.live(p.id) ? 'live' : 'local');
  /** Spending and claiming on a live profile never touch gold, XP or the inventory; the server's commands do (`buyLive`, `claimLive`). */
  const serverOwnsEconomy = (p: Profile): boolean => modeOf(p) !== 'local';
  // ---------- Profil, Statistiken, Erfolge ----------
  // Profil-Zustand (S.profile = aktives Profil, S.profiles = alle, S.coopProf = Profil-IDs je Seite) lebt in app.session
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
    if (p) d.economy?.activated?.(p.id);
  }
  /** Profil-Button neu zeichnen; ohne sichtbaren Fortschritt (Puristen-Modus) ohne Level. */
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
  // Onboarding abgeschlossen: Profil anlegen und aktivieren (die Ansicht wechselt der Screen)
  function createProfile(d: OnboardDraft): Profile {
    S.profile = normProfile({ name: d.name || randomName(Math.random), color: d.color, ball: DEFAULT_BALL, ballEquipmentVersion: BALL_EQUIPMENT_VERSION, country: d.country });
    S.profiles.push(S.profile); S.stats[S.profile.id] = newProfileStats(); saveProfile();
    if (d.explicitInputs) setInputs(d.inputs, S.profile.id);
    applyProfileToPlayer1(); applyColors(true);
    activateQuestProfile();
    return S.profile;
  }
  // Welches Profil spielt auf Seite i? (null = keins → keine Statistik für diese Seite)
  function profileAt(i: number): Profile | null {
    if (S.mode === 'bot') return i === 0 ? S.profile : null;
    if (S.mode === '2p') return profileById(S.coopProf[i]);
    if (S.mode === 'online') return onlineProfileAt(S, i);   // only this device's profile; the opponent's is theirs to record
    if (S.mode === 'tournament' && tour.cur) { const pl = i === 0 ? tour.cur.a : tour.cur.b; return profileById(pl.profileId); }
    return null;
  }
  // Lokal Coop: Name, Farbe (und beim Anheften das Gerät) aus den gewählten Profilen übernehmen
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
    // Nur im Menü: in einem pausierten Spiel würde das die Skins beider Seiten überschreiben.
    if (S.match.phase === 'menu') assignMenuSkins(app, S.profile);
    if (!S.profile) return;
    playerNames[0] = S.profile.name; S.playerColor = S.profile.color;
    if (!twoHumans()) devs[0] = effectiveInputs(inputSelection(), localInputCapabilities(), app.ui.tiltDenied)[0];   // single human: 'auto' (all devices) stays valid, applyModeDefaults concretizes it for two
  }

  // ---------- Profil-Felder: mutieren, speichern, Folgen anwenden (eine Stelle) ----------
  /** Schreibt ein Feld des aktiven Profils; `follow` läuft erst nach dem Speichern. */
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
  /** Inventar: Item ausrüsten bzw. Slot leeren; die Menüfigur wechselt sofort, danach wird das Profil gespeichert. */
  function equipItem(id: string): void {
    if (!S.profile) return;
    const color = colorOfItem(id);
    if (color) { if (S.profile.inventory.includes(id)) setProfileColor(color); return; }
    if (ballById(id)) { S.profile.ball = equipBall(S.profile, id); delete S.profile.ballRandom; clearItemPreview(); }
    else equipSkin(app, S.profile, equip(S.profile, id));
    saveProfile();
  }
  /** Wear set (#1282): every owned part of the set at once, other slots as they were; saved at once like `equipItem`. */
  function equipSet(id: string): void {
    if (!S.profile) return;
    equipSkin(app, S.profile, equipSetParts(S.profile, id)); saveProfile();
  }
  function unequipSlot(slot: ItemSlot): void {
    if (!S.profile) return;
    equipSkin(app, S.profile, unequip(S.profile, slot)); saveProfile();
  }

  /** Inventar-Vorschau: nur die Menüfigur, nie gespeichert. */
  function previewItem(id: string): void { if (S.profile && !ballById(id)) previewSkin(app, S.profile, id); }
  function clearItemPreview(): void { clearPreview(app, S.profile); }

  /** Per-profile stats (live); a profile without a stored entry starts from defaults. */
  function statsOf(p: Profile): ProfileStats { return S.stats[p.id] || (S.stats[p.id] = newProfileStats()); }
  /** Mutates the profile's stats, persists only that stats document and toasts tiers crossed by the mutation. */
  function mutateStats(p: Profile, withName: boolean, mutate: (st: ProfileStats) => void): void {
    const { unlocks } = mutateWithUnlocks({ stats: () => statsOf(p), owned: () => ownedCounts(p.inventory), name: p.name, withName }, st => {
      mutate(st);
      saveStatsOf(p.id);
    });
    announceUnlocks(p.id, unlocks);
  }
  /** Puristen-Modus: Erfolge zählen weiter, nur der Toast entfällt; ob er erscheint, entscheidet erst die Anzeige (`show`). */
  /** Tiers reached this page session, for the pause-menu achievements order; memory only. */
  const recentUnlocks = createRecentUnlocks();
  function announceUnlocks(profileId: string, unlocks: readonly AchievementUnlock[]): void {
    recentUnlocks.record(profileId, unlocks.map(u => u.id));
    const show = () => visibleFeatures(S).achievements;
    // A paying tier names its reward (#1406); the text is read when the toast fires, so purist mode drops it then.
    for (const u of unlocks) setTimeout(() => toast({ ic: u.icon, title: u.title, sub: u.sub, note: unlockToastNote(visibleFeatures(S).progression ? u.gold : 0), show }), 600);
  }

  /** A command the server did not book, as the player reads it. Gold stays as it was. */
  function notBooked(sub: string, title = t('screens.shop.notBooked')): void {
    toast({ ic: 'mark:warning', title, sub, show: () => visibleFeatures(S).inventory });
  }
  const needsConnection = (sub = ''): void => notBooked(sub, t('screens.shop.needsConnection'));
  /**
   * Claim on a live profile (#1346 slice 4): one command per open tier, in order. The server pays; the client only records the
   * tier as claimed (`achClaims`), never gold or XP. Stops at the first tier the server did not book and says why.
   */
  async function claimLive(p: Profile, id: string, rewardTier?: number): Promise<number> {
    const ac = ACH.find(a => a.id === id), command = d.economy?.command;
    if (!ac || !command) return 0;
    const st = statsOf(p), reached = Math.min(achTier(ac, st, ownedCounts(p.inventory)), rewardTier ?? ac.tiers.length);
    let paid = 0;
    for (let tier = (st.achClaims?.[id] ?? 0) + 1; tier <= reached; tier++) {
      if (achTierGold(ac, tier) <= 0) continue;
      const res = await command({ kind: 'achievement', profileId: p.id, id, tier });
      if (res.kind === 'ok') paid += 'gold' in res.reply ? res.reply.gold : 0;
      else if (!(res.kind === 'refused' && res.error === 'claimed')) {
        if (res.kind === 'offline') needsConnection(ac.name); else notBooked(ac.name);
        break;
      }
      st.achClaims = { ...st.achClaims, [id]: tier };
      saveStatsOf(p.id);
    }
    if (paid > 0) toast({ ic: ac.ic, title: t('screens.ach.claimedTitle', { gold: paid }), sub: ac.name, show: () => visibleFeatures(S).achievements });
    refreshProfileButton();
    return paid;
  }

  /** Claim button (#1406): pays every open tier of `id` through the profile layer, saves the stats once and confirms with a toast. Tiers the payout crosses (lifetime gold) are announced like any other. */
  function claimAchievement(id: string, rewardTier?: number): number | Promise<number> {
    const p = S.profile; if (!p) return 0;
    const mode = modeOf(p);
    if (mode === 'offline') { needsConnection(); return 0; }
    if (mode === 'live') return d.economy?.command ? claimLive(p, id, rewardTier) : 0;
    const { result: gold, unlocks } = mutateWithUnlocks(
      { stats: () => statsOf(p), owned: () => ownedCounts(p.inventory), name: p.name, withName: false },
      (st, owned) => payAchievement(st, id, owned), (gold: number) => gold > 0,
    );
    if (gold <= 0) return 0;
    saveStatsOf(p.id);
    const ac = ACH.find(a => a.id === id);
    toast({ ic: ac?.ic ?? 'mark:info', title: t('screens.ach.claimedTitle', { gold }), sub: ac?.name ?? '', show: () => visibleFeatures(S).achievements });
    announceUnlocks(p.id, unlocks);
    refreshProfileButton();
    return gold;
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
    let unpaid = false, booked = 0;
    if (p && serverOwnsEconomy(p)) {
      // Slice 4: the server pays. The local quest state stores the receipt only (`unpaid`), so it shows the quest as claimed.
      const command = d.economy?.command;
      if (modeOf(p) === 'offline') { needsConnection(); return 0; }
      if (!command) return 0;
      const res = await command({ kind: 'quest', profileId, questId: instanceId });
      if (res.kind === 'ok') booked = 'gold' in res.reply ? res.reply.gold : 0;
      else if (!(res.kind === 'refused' && res.error === 'claimed')) {
        if (res.kind === 'offline') needsConnection(); else if (res.kind === 'refused') notBooked('', t(questRefusal(res.error))); else notBooked('');
        return 0;
      }
      unpaid = true;
    }
    const claim = async (): Promise<number> => {
      if (unpaid) { await d.quests.quests.claim(profileId, instanceId, { unpaid: true }); return booked; }
      return d.quests.quests.claim(profileId, instanceId);
    };
    if (!p) return claim();
    // Claims retain their starting ownership across the await, as before; unrelated purchases have their own announcements.
    const owned = ownedCounts(p.inventory);
    const { result: gold, unlocks } = await mutateWithUnlocks(
      { stats: () => statsOf(p), owned: () => owned, name: p.name, withName: false }, claim, (gold: number) => gold > 0,
    );
    if (gold > 0) {
      announceUnlocks(p.id, unlocks);
      refreshProfileButton();
    }
    return gold;
  }

  /** A refused purchase: `buy`/`buySet` would throw here; the screen gets a toast instead of an error. */
  function refusePurchase(status: Exclude<BuyStatus, { kind: 'buyable' }>, sub: string): false {
    toast({ ic: 'mark:warning', title: status.kind === 'season' ? t(seasonKey(status.season)) : t(status.kind === 'owned' ? 'screens.shop.toastOwned' : 'screens.shop.toastShort'), sub, show: () => visibleFeatures(S).inventory });
    return false;
  }
  /** Runs one purchase on the active profile: saves profile AND stats once and announces the tiers it crossed. The snapshot is taken before `purchase`, else a completed set or wardrobe step is never toasted. */
  function purchase(p: Profile, run: () => void): void {
    const { unlocks } = mutateWithUnlocks({ stats: () => statsOf(p), owned: () => ownedCounts(p.inventory), name: p.name, withName: false }, () => {
      run();
      saveProfile(); saveStatsOf(p.id);
    });
    announceUnlocks(p.id, unlocks);
  }
  const boughtToast = (sub: string) => toast({ ic: 'mark:shopping', title: t('screens.shop.toastBought'), sub, show: () => visibleFeatures(S).inventory });

  /**
   * Purchase on a live profile (#1346 slice 4). The local checks run against the server's gold and items, so an obvious refusal
   * needs no request; the server decides. Its booking is mirrored into the inventory (adds only): gold stays the server's.
   */
  function buyLive(p: Profile, id: string): boolean | Promise<boolean> {
    const view = d.economy?.view, command = d.economy?.command;
    if (!view || !command) return false;
    const seasons = itemSeasons(), sub = itemLabel(id);
    const mirror = (extra: string[] = []) => mirrorOwned(p, extra);
    const first = view(p.id);
    if (!first) return false;
    const status = buyStatus({ ...p, inventory: [...new Set([...p.inventory, ...first.owned])] }, { ...statsOf(p), gold: first.gold }, id, seasons);
    if (status.kind === 'owned') mirror();
    if (status.kind !== 'buyable') return refusePurchase(status, sub);
    return (async () => {
      const res = await command({ kind: 'shop', profileId: p.id, itemId: id });
      if (res.kind === 'ok') {
        mirror([id]);
        if (colorOfItem(id)) equipItem(id);
        boughtToast(sub);
        return true;
      }
      if (res.kind === 'refused' && res.error === 'owned') mirror([id]);
      shopNotBooked(res, sub);
      return false;
    })();
  }
  /** Mirrors the server's items into the inventory (adds only); `extra`: what a reply just booked. Gold stays the server's. */
  function mirrorOwned(p: Profile, extra: readonly string[] = []): void {
    const missing = [...(d.economy?.view?.(p.id)?.owned ?? []), ...extra].filter(i => !p.inventory.includes(i));
    if (missing.length) purchase(p, () => { p.inventory.push(...new Set(missing)); });
  }
  /** The message of a shop command the server did not book: the same for an item and a set (#1523). */
  function shopNotBooked(res: Exclude<CommandResult, { kind: 'ok' }>, sub: string): void {
    const title = (key: string): void => notBooked(sub, t(key as 'screens.shop.notBooked'));
    if (res.kind === 'offline') needsConnection(sub);
    else if (res.kind === 'refused' && res.error === 'short') title('screens.shop.toastShort');
    else if (res.kind === 'refused' && res.error === 'owned') title('screens.shop.toastOwned');
    else if (res.kind === 'refused' && res.error === 'out-of-season') title('screens.shop.outOfSeason');
    else if (res.kind === 'refused' && res.error === 'stale-quote') title('screens.shop.staleQuote');
    else title('screens.shop.notBooked');
  }
  /**
   * Set purchase on a live profile (#1523): one set command through the server's set route, checked locally against the
   * server's gold and items first, like `buyLive`. The parts the server booked are mirrored into the inventory.
   */
  function buySetLive(p: Profile, set: NonNullable<ReturnType<typeof cosmeticSetById>>, name: string): boolean | Promise<boolean> {
    const view = d.economy?.view, command = d.economy?.command;
    const first = view?.(p.id);
    if (!first || !command) return false;
    const status = setBuyStatus({ ...p, inventory: [...new Set([...p.inventory, ...first.owned])] }, { ...statsOf(p), gold: first.gold }, set, itemSeasons());
    if (status.kind === 'owned') mirrorOwned(p);
    if (status.kind !== 'buyable') return refusePurchase(status, name);
    return (async () => {
      const res = await command({ kind: 'set', profileId: p.id, setId: set.id });
      if (res.kind === 'ok') {
        mirrorOwned(p, 'items' in res.reply ? res.reply.items : []);
        boughtToast(name);
        return true;
      }
      if (res.kind === 'refused' && res.error === 'owned') mirrorOwned(p, set.items);   // the server owns every part
      shopNotBooked(res, name);
      return false;
    })();
  }
  /** Kauf im Shop: Gold abziehen, Item ins Inventar, Profil UND Statistik speichern, toasten. */
  function buyItem(id: string): boolean | Promise<boolean> {
    const p = S.profile; if (!p) return false;
    const mode = modeOf(p);
    if (mode === 'offline') { needsConnection(itemLabel(id)); return false; }
    if (mode === 'live') return buyLive(p, id);
    const seasons = itemSeasons(), status = buyStatus(p, statsOf(p), id, seasons);
    if (status.kind !== 'buyable') return refusePurchase(status, itemLabel(id));
    purchase(p, () => buy(p, statsOf(p), id, seasons));
    if (colorOfItem(id)) equipItem(id);
    boughtToast(itemLabel(id));
    return true;
  }
  /** Set purchase (#1282): one status check, the set price deducted once, every missing part added, one save; feedback like `buyItem`. Live: `buySetLive`. */
  function buySet(id: string): boolean | Promise<boolean> {
    const p = S.profile, set = cosmeticSetById(id); if (!p || !set) return false;
    const mode = modeOf(p), name = t(cosmeticSetKey(id));
    if (mode === 'offline') { needsConnection(name); return false; }
    if (mode === 'live') return buySetLive(p, set, name);
    const seasons = itemSeasons(), status = setBuyStatus(p, statsOf(p), set, seasons);
    if (status.kind !== 'buyable') return refusePurchase(status, name);
    purchase(p, () => buySetParts(p, statsOf(p), id, seasons));
    boughtToast(name);
    return true;
  }

  /** XP des Profils; Level und Ringfüllung werden daraus abgeleitet. */
  function xpOf(p: Profile): number { return d.economy?.xp?.(p.id) ?? statsOf(p).xp; }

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

  const afkSettlement = createAfkSettlement({
    session: S, repo, hour: () => new Date().getHours(),
    schedule: (ms, run) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); },
    reportSave, saveProfile, announceUnlocks, refreshProfileButton, keepServerEconomy,
  });

  /** Records an agreed online forfeit; the game consumes the terminal result exactly once. */
  function recordProfileForfeit(winIdx: number): void {
    if (S.mode !== 'online' || (winIdx !== 0 && winIdx !== 1)) return;
    const side = S.online.side, p = onlineProfileAt(S, side);
    if (!p || !afkSettlement.claim()) return;
    const { unlocks } = settleGame(statsOf(p), { kind: 'forfeit', name: p.name, side, winner: winIdx, full: fullMatchPlayed() }, { hour: new Date().getHours(), inventory: p.inventory, seasons: itemSeasons() });
    saveStatsOf(p.id);
    announceUnlocks(p.id, unlocks);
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
    const points: [number, number] = [0, 1].map(i => match.setScores.reduce((n, sc) => n + sc[i], 0) + match.score[i]) as [number, number];
    return previewRunningGame(st, side, { points, stats: match.stats, playSeconds: match.playSeconds });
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
    const views: [GameAwardView | null, GameAwardView | null] = [null, null];
    for (let i = 0; i < 2; i++) {
      const p = profiles[i], base = awards[i]; if (!p || !base) continue;
      const st = statsOf(p);
      const settled = keepServerEconomy(p, st, () => settleGame(st, { kind: 'game', name: p.name, side: i as 0 | 1, result, base, full }, { hour: new Date().getHours(), inventory: p.inventory, seasons: itemSeasons() }));
      saveStatsOf(p.id);
      if (settled.view?.levelItems) saveProfile();   // the milestone items are in the inventory now
      announceUnlocks(p.id, settled.unlocks);
      views[i] = settled.view;
      if (p === S.profile) refreshProfileButton();
    }
    settleQuestMatch(winIdx as 0 | 1, ms);
    S.lastAwards = views;   // neues Tupel pro Spiel: das Game-Over-Overlay baut die Karten nur bei neuer Referenz
  }

  // ---------- Turnier ----------
  function tourRecord(winIdx: number, ms: MatchStats): void {
    recordResult(tour, { winIdx: winIdx as 0 | 1, score: match.score, sets: match.sets, setsMode: S.setsMode, stats: ms });
    if (tour.stage === 'done') {
      const first = podium(tour).first, awards = tournamentAwards(tour);
      tour.players.forEach((pl, i) => { const p = profileById(pl.profileId); if (!p) return; mutateStats(p, true, st => { recordTournament(st, first === i); keepServerEconomy(p, st, () => applyAward(st, awards[i])); }); });
    }
  }

  /** Die Profil-Operationen, die die UI über den Kontext erreicht (UiContext.profileActions). */
  const profileActions: ProfileActions = {
    setInputs, setName: setProfileName, setColor: setProfileColor, setCountry: setProfileCountry, setDevice: setProfileDevice,
    create: newProfile, switchTo: switchProfile, deleteActive: deleteActiveProfile, createFromDraft: createProfile,
    equip: equipItem, equipRandom, unequip: unequipSlot, preview: previewItem, clearPreview: clearItemPreview, refreshButton: refreshProfileButton,
    claimAchievement,
  };

  return {
    inputSelection, setInputs, profileById, refreshProfileButton, newProfile, switchProfile, deleteActiveProfile, createProfile, profileAt,
    applyCoopProfiles, applyProfileToPlayer1, setProfileName, setProfileColor, equipRandom, rerollRandomPicks, rerollAfterQuit,
    refreshMenuBlobColor, profileCloseTarget, profileClosesToMenuOpener, accountLinkShowsSettings, setProfileCountry, setProfileDevice,
    equipItem, equipSet, recentUnlocks, buyItem, buySet, claimAchievement, claimQuest, xpOf, secret, inviteToken, recordLinkJoin, recordProfileForfeit, recordProfileOnlineResult,
    trackOnlineStreak, recordLocalDeparture, recordBotWatchTime, runningStats, recordProfileGame, tourRecord, profileActions,
  };
}
