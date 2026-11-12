import { BALL_EQUIPMENT_VERSION, DEFAULT_BALL, ballById } from '../data/balls';
import { FREE_COLORS, fallbackColor } from '../data/colors';
import { ownedColors } from '../profile/colors';
import { defaultInputs, effectiveInputs, inputKey, legacyInputs, preferredInputs, reduceInputs, type InputSelection } from '../profile/input-selection';
import { podium } from '../tournament/bracket';
import { recordResult } from '../tournament/run';
import { randomName } from '../data/names';
import { mathRng } from '../sim/rng';
import type { MatchStats } from '../sim/types';
import type { ScoredAfk } from '../game/online-terminal';
import { newId, newProfileStats, freeColor as pickFreeColor } from '../profile/model';
import { achTiers, unlocksBetween, type AchievementUnlock } from '../profile/achievements';
import { createRecentUnlocks } from '../profile/recent-unlocks';
import { bumpSecret, hasAfkReceipt, recordLinkJoin as addLinkJoin, recordTournament } from '../profile/stats';
import { settleGame } from '../profile/settle';
import { previewRunningGame } from '../profile/preview';
import { buy, buyStatus } from '../profile/shop';
import { itemLabel } from '../ui/screens/shop';
import { afkAward, applyAward, gameAwards, tournamentAwards, type GameAwardView } from '../profile/economy';
import { normProfile as decodeProfile } from '../storage/profile-codec';
import { visibleFeatures } from '../profile/features';
import type { Profile, ProfileRef, ProfileStats } from '../config/types';
import type { OnboardDraft } from '../ui/screens/onboarding';
import type { ProfileActions } from '../ui/context';
import { localInputCapabilities } from '../ui/device';
import { toast } from '../ui/components/toast';
import { t } from '../i18n';
import { updateProfileButton } from '../ui/screens/profile';
import { app, S, devs, playerNames, tour, match, repo, applyColors, twoHumans } from './host';
import { assignMenuSkins, clearPreview, equipSkin, previewSkin } from '../game/skins';
import { customDiffers, customOn, effSets, effTarget, targetScore } from '../config/rules';
import { ruleInputs } from '../game/session';
import { onlineProfileAt } from '../game/online-match';
import { createFxRng } from './fx-rng';
import { equip, equipBall, rerollPick, unequip } from '../profile/inventory';
import { colorOfItem, wardrobeOwned, type ItemSlot } from '../data/items';
import type { ColorName } from '../data/colors';
import { reportSave, saveProfile, saveStatsOf } from './persistence';

// ---------- Profil, Statistiken, Erfolge ----------
// Profil-Zustand (S.profile = aktives Profil, S.profiles = alle, S.coopProf = Profil-IDs je Seite) lebt in app.session
// legacy: decodeProfile returns null for garbage, but every caller here passes a well-formed object
const normProfile = (p: unknown): Profile => decodeProfile(p, () => newId(mathRng)) as Profile;
export function inputSelection(id: string | null = S.profile?.id ?? null): InputSelection {
  const prefs = S.inputPreferences;
  if (prefs.version === 0 && !prefs.choices[inputKey(id)] && !prefs.deleted.includes(inputKey(id))) {
    const legacy = legacyInputs(profileById(id)?.device, localInputCapabilities());
    if (legacy) return reduceInputs(legacy, localInputCapabilities());
  }
  return preferredInputs(prefs, id, localInputCapabilities());
}
export function setInputs(selection: InputSelection, id: string | null = S.profile?.id ?? null): void {
  const choice = selection.length === 1 ? [...selection] : reduceInputs(selection, localInputCapabilities()); // one device per identity, whatever the caller passes
  S.inputPreferences.choices[inputKey(id)] = choice;
  reportSave(repo.setInputSelection(id, choice));
  if (!twoHumans()) devs[0] = effectiveInputs(inputSelection(), localInputCapabilities(), app.ui.tiltDenied)[0];
}
export function profileById(id: ProfileRef | undefined): Profile | null { return S.profiles.find(p => p.id === id) || null; }
function setActiveProfile(p: Profile | null): void {
  S.profile = p; saveProfile();
  applyProfileToPlayer1(); applyColors(false); refreshProfileButton();
}
/** Profil-Button neu zeichnen; ohne sichtbaren Fortschritt (Puristen-Modus) ohne Level. */
export function refreshProfileButton(): void {
  updateProfileButton(S.profile, S.profile && visibleFeatures(S).progression ? xpOf(S.profile) : null);
}
export function newProfile(): Profile {
  const np = normProfile({ name: randomName(Math.random), color: freeColor(S.profiles.map(q => q.color), FREE_COLORS), ball: DEFAULT_BALL, ballEquipmentVersion: BALL_EQUIPMENT_VERSION, country: (S.profile as Profile).country });
  S.profiles.push(np); S.stats[np.id] = newProfileStats(); setActiveProfile(np); return np;
}
export function switchProfile(id: string): void { setActiveProfile(profileById(id)); }
export function deleteActiveProfile(): Profile {
  const gone = S.profile as Profile; S.profiles = S.profiles.filter(p => p !== gone);
  delete S.inputPreferences.choices[inputKey(gone.id)]; delete S.inputPreferences.recovery[inputKey(gone.id)];
  if (!S.inputPreferences.deleted.includes(inputKey(gone.id))) S.inputPreferences.deleted.push(inputKey(gone.id));
  reportSave(repo.deleteInputSelection(gone.id));
  delete S.stats[gone.id]; reportSave(repo.deleteStats(gone.id));
  S.coopProf = S.coopProf.map(id => id === gone.id ? null : id) as typeof S.coopProf;
  setActiveProfile(S.profiles[0] ?? null); return gone;
}
// Onboarding abgeschlossen: Profil anlegen und aktivieren (die Ansicht wechselt der Screen)
export function createProfile(d: OnboardDraft): Profile {
  S.profile = normProfile({ name: d.name || randomName(Math.random), color: d.color, ball: DEFAULT_BALL, ballEquipmentVersion: BALL_EQUIPMENT_VERSION, country: d.country });
  S.profiles.push(S.profile); S.stats[S.profile.id] = newProfileStats(); saveProfile();
  if (d.explicitInputs) setInputs(d.inputs, S.profile.id);
  applyProfileToPlayer1(); applyColors(true);
  return S.profile;
}
export const freeColor = (exclude: readonly string[], pool?: readonly ColorName[]) => pickFreeColor(exclude, mathRng, pool);
// Welches Profil spielt auf Seite i? (null = keins → keine Statistik für diese Seite)
export function profileAt(i: number): Profile | null {
  if (S.mode === 'bot') return i === 0 ? S.profile : null;
  if (S.mode === '2p') return profileById(S.coopProf[i]);
  if (S.mode === 'online') return onlineProfileAt(S, i);   // only this device's profile; the opponent's is theirs to record
  if (S.mode === 'tournament' && tour.cur) { const pl = i === 0 ? tour.cur.a : tour.cur.b; return profileById(pl.profileId); }
  return null;
}
// Lokal Coop: Name, Farbe (und beim Anheften das Gerät) aus den gewählten Profilen übernehmen
export function applyCoopProfiles(): void {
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
export function applyProfileToPlayer1(): void {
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
export function setProfileName(name: string): void {
  editProfile(p => { p.name = name; }, () => { if (S.mode !== '2p') applyProfileToPlayer1(); });
}
/** Writes the colour; `random` keeps (true) or clears (false) the Random flag. Runs the follow-ups: the wardrobe sets colours too, outside the editor's close refresh. */
function writeColor(color: Profile['color'], random: boolean): void {
  editProfile(p => { p.color = color; if (random) p.colorRandom = true; else delete p.colorRandom; }, () => { applyProfileToPlayer1(); applyColors(false); refreshProfileButton(); });
}
/** A concrete colour turns Random off. */
export function setProfileColor(color: Profile['color']): void { writeColor(color, false); }
/** Cosmetic draws (#577) use the cosmetics stream, never Math.random (see fx-rng.ts). */
// A fixed debug seed keeps harness runs repeatable, like botRng in wiring.ts.
const pickRng = createFxRng(typeof location !== 'undefined' && new URLSearchParams(location.search).get('wbdebug') === '1' ? 281 : undefined);
const pickSource = (): number => pickRng.next();
/** Equips Random for the ball or colour (also rerolls while it is already worn). Draws only owned items; `ball`/`color` keep the concrete pick. */
export function equipRandom(kind: 'ball' | 'color'): void {
  const p = S.profile; if (!p) return;
  if (kind === 'ball') { p.ballRandom = true; p.ball = rerollPick(p, 'ball', pickSource); clearItemPreview(); saveProfile(); }
  else writeColor(rerollPick(p, 'color', pickSource), true);
}
/**
 * Draws a new pick for every flagged field in `kinds` (when a match ends, or when the menu ball or blob is clicked). Returns true when something changed hands.
 * `matchOver`: the finished match stays on screen, so its blob colours are not touched; the next match start applies the new colour.
 */
export function rerollRandomPicks(kinds: readonly ('ball' | 'color')[] = ['ball', 'color'], opts: { matchOver?: boolean } = {}): boolean {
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
export function rerollAfterQuit(): void {
  if (S.mode !== 'bots' && !['menu', 'tourney', 'over'].includes(S.match.phase)) rerollRandomPicks();
}
/** A pick drawn at game over left the menu blob in the finished match's colour: show the pick the next match uses. */
export function refreshMenuBlobColor(): void {
  if (S.profile?.colorRandom && profileAt(0) === S.profile) { applyProfileToPlayer1(); applyColors(false); }
}
export interface ProfileCloseInputs { pendingDestination: boolean; hasProfile: boolean; settingsTarget: boolean; }
/** Where a profile Close goes, in rule order: a deferred link destination, onboarding, Settings (a Settings target or a live match), else the profile's opener. */
export function profileCloseTarget(c: ProfileCloseInputs): 'destination' | 'onboarding' | 'settings' | 'opener' {
  if (c.pendingDestination) return 'destination';
  if (!c.hasProfile) return 'onboarding';
  return c.settingsTarget || S.match.phase !== 'menu' ? 'settings' : 'opener';
}
/** True while a profile Close ends in the profile's own opener: no link, profile present, no Settings target, menu phase. */
export function profileClosesToMenuOpener(c: ProfileCloseInputs): boolean {
  return profileCloseTarget(c) === 'opener';
}
/** An account link (login, deletion) opens Settings first unless the menu or bracket already shows; a live or finished match needs it as the way back. */
export function accountLinkShowsSettings(): boolean {
  return !['menu', 'tourney'].includes(S.match.phase);
}
export function setProfileCountry(country: string): void { editProfile(p => { p.country = country; }); }
export function setProfileDevice(device: Profile['device']): void {
  setInputs(legacyInputs(device, localInputCapabilities()) ?? defaultInputs(localInputCapabilities()));
}
/** Inventar: Item ausrüsten bzw. Slot leeren; die Menüfigur wechselt sofort, danach wird das Profil gespeichert. */
export function equipItem(id: string): void {
  if (!S.profile) return;
  const color = colorOfItem(id);
  if (color) { if (S.profile.inventory.includes(id)) setProfileColor(color); return; }
  if (ballById(id)) { S.profile.ball = equipBall(S.profile, id); delete S.profile.ballRandom; clearItemPreview(); }
  else equipSkin(app, S.profile, equip(S.profile, id));
  saveProfile();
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
  const st = statsOf(p), before = achTiers(st);
  mutate(st);
  saveStatsOf(p.id);
  announceUnlocks(p.id, unlocksBetween(before, st, p.name, withName));
}
/** Puristen-Modus: Erfolge zählen weiter, nur der Toast entfällt; ob er erscheint, entscheidet erst die Anzeige (`show`). */
/** Tiers reached this page session, for the pause-menu achievements order; memory only. */
export const recentUnlocks = createRecentUnlocks();
function announceUnlocks(profileId: string, unlocks: readonly AchievementUnlock[]): void {
  recentUnlocks.record(profileId, unlocks.map(u => u.id));
  const show = () => visibleFeatures(S).achievements;
  for (const u of unlocks) setTimeout(() => toast({ ic: u.icon, title: u.title, sub: u.sub, show }), 600);
}

/** Kauf im Shop: Gold abziehen, Item ins Inventar, Profil UND Statistik speichern, toasten. */
export function buyItem(id: string): boolean {
  const p = S.profile; if (!p) return false;
  const status = buyStatus(p, statsOf(p), id);
  if (status.kind !== 'buyable') {   // `buy` würfe hier; der Screen soll Rückmeldung statt eines Fehlers bekommen
    toast({ ic: '⚠️', title: t(status.kind === 'owned' ? 'screens.shop.toastOwned' : 'screens.shop.toastShort'), sub: itemLabel(id), show: () => visibleFeatures(S).inventory });
    return false;
  }
  const tiersBefore = achTiers(statsOf(p), wardrobeOwned(p.inventory));
  buy(p, statsOf(p), id);
  saveProfile(); saveStatsOf(p.id);
  announceUnlocks(p.id, unlocksBetween(tiersBefore, statsOf(p), p.name, false, wardrobeOwned(p.inventory)));
  if (colorOfItem(id)) equipItem(id);
  toast({ ic: '🛍️', title: t('screens.shop.toastBought'), sub: itemLabel(id), show: () => visibleFeatures(S).inventory });
  return true;
}

/** XP des Profils; Level und Ringfüllung werden daraus abgeleitet. */
export function xpOf(p: Profile): number { return statsOf(p).xp; }

export function secret(key: string, n = 1): void {
  if (!S.profile) return;
  mutateStats(S.profile, false, st => bumpSecret(st, key, n));
}

/** The active profile's invite token for `hello`, made on first use; null without a profile. Never the profile id. */
export function inviteToken(): string | null {
  const p = S.profile; if (!p) return null;
  const st = statsOf(p);
  if (!st.inviteToken) { st.inviteToken = newId(mathRng) + newId(mathRng); saveStatsOf(p.id); }
  return st.inviteToken;
}

/** A guest that came through this profile's room link finished the handshake: counts once per guest hash. */
export function recordLinkJoin(hash: string): void {
  if (!S.profile) return;
  mutateStats(S.profile, false, st => addLinkJoin(st, hash));
}

/** The rules a game was played under: online the handshake's (as effective values), otherwise the local settings. */
/** The match ran on custom rules that differ from the defaults. */
function houseRulesPlayed(): boolean { const r = ruleInputs(S); return customOn(r) && customDiffers(r.custom); }

function playedRules(): { turbo: boolean; setsMode: number } {
  const r = ruleInputs(S);
  return { turbo: !customOn(r) && r.turbo, setsMode: S.mode === 'online' ? effSets(r) : r.setsMode };   // Custom hides the speed row, so a stale Turbo choice never counts, local or online
}


/** Match identity whose result was already settled in this session; guards both result paths against a second delivery. */
let settledMatchIdentity = -1;
/** True once per match identity (`newGame` and every online start/rematch advance it); false for a repeat. */
function claimSettlement(): boolean {
  if (settledMatchIdentity === S.matchIdentity) return false;
  settledMatchIdentity = S.matchIdentity; return true;
}

/** Records an agreed online forfeit; the game consumes the terminal result exactly once. */
export function recordProfileForfeit(winIdx: number): void {
  if (S.mode !== 'online' || (winIdx !== 0 && winIdx !== 1)) return;
  const side = S.online.side, p = onlineProfileAt(S, side);
  if (!p || !claimSettlement()) return;
  const { unlocks } = settleGame(statsOf(p), { kind: 'forfeit', name: p.name, side, winner: winIdx }, { hour: new Date().getHours(), inventory: p.inventory });
  saveStatsOf(p.id);
  announceUnlocks(p.id, unlocks);
}

/** A scored AFK end whose single stats write failed: the document stays in memory with its credit and receipt. */
interface PendingAfk { id: string; profileId: string; publish: () => void; tries: number; timer: ReturnType<typeof setTimeout> | null }
let pendingAfk: PendingAfk | null = null;
const AFK_RETRY_MS = 2000, AFK_RETRY_MAX = 5;

/** Writes the pending AFK document once more (the same object, never a second credit); true once it is saved. */
async function retryPendingAfk(): Promise<boolean> {
  const pend = pendingAfk, st = pend && S.stats[pend.profileId];
  if (!pend || !st) { pendingAfk = null; return false; }
  if (pend.timer) { clearTimeout(pend.timer); pend.timer = null; }
  const saved = repo.saveStats(pend.profileId, st);
  reportSave(saved);
  if (!(await saved).ok) { scheduleAfkRetry(pend); return false; }
  pendingAfk = null; pend.publish(); return true;
}
function scheduleAfkRetry(pend: PendingAfk): void {
  if (pend.tries++ >= AFK_RETRY_MAX) return;   // still in memory: any later save of this document carries it
  pend.timer = setTimeout(() => { void retryPendingAfk(); }, AFK_RETRY_MS);
}

/**
 * Credits this device's profile for a peer-agreed scored AFK end, exactly once: the statistics, the reward and the receipt
 * of the outcome id go into the stats document together, in one write. A redelivery (receipt present, also after a reload)
 * or a second match result changes nothing. The opponent's profile is theirs to record.
 * Unscored ends never reach here. Awards and toasts appear only once the write succeeded.
 */
export async function recordProfileAfk(outcome: ScoredAfk): Promise<boolean> {
  if (S.mode !== 'online' || outcome.kind !== 'scored') return false;
  const side = S.online.side, p = onlineProfileAt(S, side);
  if (!p || pendingAfk?.id === outcome.id) return false;
  const st = statsOf(p);
  if (hasAfkReceipt(st, outcome.id) || !claimSettlement()) return false;
  const { evidence } = outcome, rules = playedRules();
  const base = afkAward({
    winner: outcome.winner, side, sets: evidence.sets, setScores: evidence.setScores, score: evidence.score,
    smashes: match.stats.smashes, target: targetScore(rules.turbo), pointsToWin: effTarget(ruleInputs(S)), setsToWin: Math.floor(rules.setsMode / 2) + 1,
  });
  const points: [number, number] = [0, 1].map(i => evidence.setScores.reduce((n, s) => n + s[i], 0) + evidence.score[i]) as [number, number];
  const { view, unlocks } = settleGame(st, { kind: 'afk', name: p.name, side, winner: outcome.winner, points, stats: match.stats, playSeconds: match.playSeconds, base, receiptId: outcome.id }, { hour: new Date().getHours(), inventory: p.inventory });
  const publish = (): void => {
    S.lastAwards = side === 0 ? [view, null] : [null, view];
    announceUnlocks(p.id, unlocks);
    if (p ===S.profile) refreshProfileButton();
  };
  const saved = repo.saveStats(p.id, st);
  reportSave(saved);
  if (view?.levelItems) saveProfile();
  if ((await saved).ok) { publish(); return true; }
  const pend: PendingAfk = { id: outcome.id, profileId: p.id, publish, tries: 0, timer: null };
  pendingAfk = pend; scheduleAfkRetry(pend);
  return false;
}

/** Credit only the unrecorded part: game over followed by End game must not count twice. */
export function recordBotWatchTime(): void {
  if (S.mode !== 'bots' || !S.profile || match.phase === 'menu' || match.phase === 'tourney') return;
  const seconds = match.playSeconds - S.botWatchRecordedSeconds;
  if (seconds <= 0) return;
  mutateStats(S.profile, false, st => { st.botWatchSeconds += seconds; });
  S.botWatchRecordedSeconds = match.playSeconds;
}

/**
 * The profile's stored stats plus the running game, for the stats screen over a paused match; never stored, never synced,
 * no toast. Null (stored stats apply) unless an unfinished, not yet settled match of this profile is paused.
 */
export function runningStats(profileId: string): ProfileStats | null {
  const unfinished = S.mode === 'online' ? S.online.phase === 'playing' : match.phase === 'paused' && S.pausedFrom !== 'over';
  if (!unfinished || settledMatchIdentity === S.matchIdentity) return null;
  const side = ([0, 1] as const).find(i => profileAt(i)?.id === profileId);
  const st = S.stats[profileId];
  if (side === undefined || !st) return null;
  const points: [number, number] = [0, 1].map(i => match.setScores.reduce((n, sc) => n + sc[i], 0) + match.score[i]) as [number, number];
  return previewRunningGame(st, side, { points, stats: match.stats, playSeconds: match.playSeconds });
}

export function recordProfileGame(winIdx: number, ms: MatchStats): void {
  if (S.mode === 'bots') {
    recordBotWatchTime();
    S.lastAwards = [null, null];
    return;
  }
  if (!claimSettlement()) return;   // a second delivery of the same match pays and counts nothing
  const result = { winner: winIdx as 0 | 1, score: match.score, sets: match.sets, stats: ms, maxDeficit: match.maxDeficit, playSeconds: match.playSeconds, level: S.level, mode: S.mode, houseRules: houseRulesPlayed(), ...playedRules() };
  const profiles = [profileAt(0), profileAt(1)] as const;
  const awards = gameAwards({ winner: result.winner, sets: match.sets, setScores: match.setScores, smashes: ms.smashes, mode: S.mode, botLevel: S.level, target: targetScore(result.turbo), pointsToWin: effTarget(ruleInputs(S)) }, [!!profiles[0], !!profiles[1]]);
  const views: [GameAwardView | null, GameAwardView | null] = [null, null];
  for (let i = 0; i < 2; i++) {
    const p = profiles[i], base = awards[i]; if (!p || !base) continue;
    const settled = settleGame(statsOf(p), { kind: 'game', name: p.name, side: i as 0 | 1, result, base }, { hour: new Date().getHours(), inventory: p.inventory });
    saveStatsOf(p.id);
    if (settled.view?.levelItems) saveProfile();   // the milestone items are in the inventory now
    announceUnlocks(p.id, settled.unlocks);
    views[i] = settled.view;
    if (p === S.profile) refreshProfileButton();
  }
  S.lastAwards = views;   // neues Tupel pro Spiel: das Game-Over-Overlay baut die Karten nur bei neuer Referenz
}

// ---------- Turnier ----------
export function tourRecord(winIdx: number, ms: MatchStats): void {
  recordResult(tour, { winIdx: winIdx as 0 | 1, score: match.score, sets: match.sets, setsMode: S.setsMode, stats: ms });
  if (tour.stage === 'done') {
    const first = podium(tour).first, awards = tournamentAwards(tour);
    tour.players.forEach((pl, i) => { const p = profileById(pl.profileId); if (!p) return; mutateStats(p, true, st => { recordTournament(st, first === i); applyAward(st, awards[i]); }); });
  }
}

/** Die Profil-Operationen, die die UI über den Kontext erreicht (UiContext.profileActions). */
export const profileActions: ProfileActions = {
  setInputs, setName: setProfileName, setColor: setProfileColor, setCountry: setProfileCountry, setDevice: setProfileDevice,
  create: newProfile, switchTo: switchProfile, deleteActive: deleteActiveProfile, createFromDraft: createProfile,
  equip: equipItem, equipRandom, unequip: unequipSlot, preview: previewItem, clearPreview: clearItemPreview, refreshButton: refreshProfileButton,
};
