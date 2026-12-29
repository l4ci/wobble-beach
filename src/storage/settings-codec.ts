import { clipPlayerName, CUSTOM_KEYS, isCustomChoice, readCustomChoice } from '@wobble/shared/protocol';
import { decodeInputPreferences, emptyInputPreferences } from '../profile/input-selection';
import { DIFF } from '../config/difficulty';
import { DEFAULT_TILT_SENSITIVITY, MAX_VOLUME, VIEW_ZOOM_MIN } from '../config/constants';
import { CUSTOM_DEFAULT, type GameMode } from '../config/rules';
import { isLang } from '../i18n';
import { BIND_SETS, DEFAULT_BINDINGS, KEY_ACTIONS, cloneBindings, type Bindings } from '../config/bindings';
import { validValue, validateBindings } from '../profile/bindings-rules';
import { COLORS } from '../data/colors';
import type { ColorName } from '../data/colors';
import { PLAY_TILES } from '../config/play-tiles';
import { PLAY_HISTORY_MODES, POINT_SOUND_STYLES } from '../config/types';
import type { Device, FxFlags, Settings, TourPlayerSeed } from '../config/types';
import { FALLBACK_PLAYER_NAME } from './profile-codec';


const MODES: readonly GameMode[] = ['bot', '2p', 'bots', 'tournament'];

/** The single source of defaults and of the field list: Session init, collect/apply and encode derive from it. */
export function defaultSettings(): Settings {
  return {
    inputPreferences: emptyInputPreferences(),
    level: 1, setsMode: 1, turbo: false,
    devs: ['auto', 'arrows'],
    playerColor: 'Orange', botColorChoice: 'random',
    muted: false, volume: MAX_VOLUME, ambienceVolume: MAX_VOLUME, uiVolume: MAX_VOLUME, musicVolume: MAX_VOLUME, pointSound: 'whistle', vibration: true, touchJump: 'button', touchFixed: true, touchAutoHide: false, tiltSensitivity: DEFAULT_TILT_SENSITIVITY, purist: false, lang: null,
    fx: { gimmicks: true, clouds: true, sun: true, sea: true, shadows: true, particles: true, fps: false, screenShake: true },
    mode: 'bot',
    playCounts: { bot: 0, online: 0, '2p': 0, tournament: 0, bots: 0, event: 0, career: 0 },
    lastPlayedMode: null,
    lastPlayTile: undefined, // Tile of the last start (#3084); absent like viewZoom, so old saves keep their bytes
    playerNames: ['', ''],
    tourFormat: 'single',
    coopProf: ['__active', null],
    custom: { ...CUSTOM_DEFAULT },
    accountNudgeLastShown: 0,
    fullscreenOffered: undefined, // participates in collect/apply; old encoded settings keep their bytes
    viewZoom: undefined, // Default court size (#1559); absent like fullscreenOffered, so old saves keep their bytes
    noSpectators: undefined, // Who may watch custom online matches (#2895); absent like viewZoom
    padClaims: undefined, // Pad side claim (#2571); absent until the first claim, so old saves keep their bytes
    newsRead: [],
    bindings: cloneBindings(DEFAULT_BINDINGS),
  };
}

/** A volume step 0..MAX_VOLUME; anything else (an old save without it, junk) is full. */
const decodeVolume = (v: unknown, fallback = MAX_VOLUME): number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_VOLUME ? v as number : fallback;
const isColor = (v: unknown): v is ColorName => typeof v === 'string' && Object.prototype.hasOwnProperty.call(COLORS, v);

function parse(raw: string | null): unknown {
  if (raw === null) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

/** Longest pad model name kept (#2571); browsers report far shorter ids. */
const PAD_NAME_MAX = 256;
/** The saved pad side claim: two non-empty model names, else absent (an old save, junk). */
export function decodePadClaims(v: unknown): [string, string] | undefined {
  const name = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= PAD_NAME_MAX;
  return Array.isArray(v) && v.length === 2 && name(v[0]) && name(v[1]) ? [v[0], v[1]] : undefined;
}

const NEWS_READ_MAX = 200;
/** Read ids of the news panel: short unique strings, newest kept when a device collected more than the cap. */
function decodeNewsRead(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const ids = [...new Set(v.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 64))];
  return ids.slice(-NEWS_READ_MAX);
}

/**
 * Control bindings (#838): an old save without a table loads today's keys. Each action keeps a stored value of the
 * right type (non-reserved key code of 1..32 chars; non-reserved standard button index 0..16; null only for jump2) and
 * otherwise falls back to its own default. A table that still collides as a whole loads the full defaults, so a
 * stored blob can never introduce a new collision. Always a fresh copy: the defaults are frozen.
 */
export function decodeBindings(raw: unknown): Bindings {
  const out = cloneBindings(DEFAULT_BINDINGS);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const set of BIND_SETS) {
    const stored: unknown = (raw as Record<string, unknown>)[set];
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) continue;
    const target = out[set] as Record<string, string | number | null>;
    for (const action of KEY_ACTIONS) {
      const v: unknown = (stored as Record<string, unknown>)[action];
      if (v === null ? action === 'jump2' : validValue(set, v)) target[action] = v as string | number | null;
    }
  }
  return validateBindings(out) ? out : cloneBindings(DEFAULT_BINDINGS);
}

/** Field-by-field validation as the legacy loadSettings did; invalid JSON or fields yield `defaults`. */
export function decodeSettings(raw: string | null, defaults: Settings): Settings {
  // legacy: stored settings are untyped JSON; every field is validated below
  const st = parse(raw) as Record<string, any> | null;
  const out: Settings = { ...defaults, playCounts: { ...defaults.playCounts }, newsRead: [...defaults.newsRead], devs: [...defaults.devs], playerNames: [...defaults.playerNames], fx: { ...defaults.fx }, coopProf: [...defaults.coopProf], custom: { ...defaults.custom } };
  out.inputPreferences = decodeInputPreferences(st?.inputPreferences);
  out.bindings = decodeBindings(st?.bindings);
  if (!st || typeof st !== 'object') return out;
  if (typeof st.level === 'number' && DIFF[st.level]) out.level = st.level;
  if (st.setsMode === 1 || st.setsMode === 3 || st.setsMode === 5) out.setsMode = st.setsMode;
  out.turbo = !!st.turbo;
  // legacy: devs not whitelisted
  if (Array.isArray(st.devs) && st.devs.length === 2) out.devs = [st.devs[0] as Device, st.devs[1] as Device];
  if (st.playerColor === 'random' || isColor(st.playerColor)) out.playerColor = st.playerColor;
  if (st.botColorChoice === 'random' || isColor(st.botColorChoice)) out.botColorChoice = st.botColorChoice;
  out.pointSound = POINT_SOUND_STYLES.includes(st.pointSound) ? st.pointSound : 'whistle';
  out.volume = decodeVolume(st.volume);   // old saves have none: full, as before
  out.ambienceVolume = decodeVolume(st.ambienceVolume, out.volume);   // #2880: before it the crowd played at the effects volume
  out.uiVolume = decodeVolume(st.uiVolume);   // #2299, #2315: saves before them have none: full
  out.musicVolume = decodeVolume(st.musicVolume, defaults.musicVolume);
  out.muted = !!st.muted; out.vibration = st.vibration !== false;
  out.touchJump = st.touchJump === 'stick' ? 'stick' : 'button';
  out.touchFixed = st.touchFixed !== false;
  out.touchAutoHide = st.touchAutoHide === true;
  out.tiltSensitivity = Number.isInteger(st.tiltSensitivity) && st.tiltSensitivity >= 1 && st.tiltSensitivity <= 10 ? st.tiltSensitivity : DEFAULT_TILT_SENSITIVITY;
  // In-game zoom-out (#1559): a factor of Default below 1; Default, old saves and junk are absent.
  const zoom = typeof st.viewZoom === 'number' && Number.isFinite(st.viewZoom) ? Math.max(VIEW_ZOOM_MIN, st.viewZoom) : 1;
  out.viewZoom = zoom < 1 ? zoom : undefined;
  out.noSpectators = st.noSpectators === true || undefined;
  out.padClaims = decodePadClaims(st.padClaims);
  out.purist = st.purist === true;
  out.accountNudgeLastShown = Number.isSafeInteger(st.accountNudgeLastShown) && st.accountNudgeLastShown >= 0 && st.accountNudgeLastShown <= 8.64e15 ? st.accountNudgeLastShown : 0;
  out.fullscreenOffered = st.fullscreenOffered === true ? true : undefined;
  out.newsRead = decodeNewsRead(st.newsRead);
  out.lang = isLang(st.lang) ? st.lang : null;
  if (st.fx) for (const k of Object.keys(out.fx) as (keyof FxFlags)[]) if (typeof st.fx[k] === 'boolean') out.fx[k] = st.fx[k];
  if (MODES.includes(st.mode)) out.mode = st.mode;
  // Missing history is a migration to empty, independent of the old setup preference.
  out.lastPlayedMode = PLAY_HISTORY_MODES.includes(st.lastPlayedMode) ? st.lastPlayedMode : null;
  out.lastPlayTile = PLAY_TILES.includes(st.lastPlayTile) ? st.lastPlayTile : undefined;
  for (const mode of PLAY_HISTORY_MODES) {
    const count: unknown = st.playCounts && typeof st.playCounts === 'object' && !Array.isArray(st.playCounts) ? st.playCounts[mode] : undefined;
    out.playCounts[mode] = typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : 0;
  }
  if (st.tourFormat === 'double' || st.tourFormat === 'single') out.tourFormat = st.tourFormat;
  if (st.custom && typeof st.custom === 'object') {
    out.custom = { ...CUSTOM_DEFAULT };
    if (typeof st.custom.on === 'boolean') out.custom.on = st.custom.on;
    for (const k of CUSTOM_KEYS) {
      // A value an earlier release offered reads as the choice that replaced it (Moon gravity 0.55 is 0.7, #2492).
      const v = readCustomChoice(k, st.custom[k]);
      if (isCustomChoice(k, v)) (out.custom as Record<string, unknown>)[k] = v;
    }
  }
  if (Array.isArray(st.coopProf)) out.coopProf = [st.coopProf[0] || null, st.coopProf[1] || null];
  else if (st.coopUseProfile !== false) out.coopProf = ['__active', null];   // migration: old flag -> active profile
  // legacy 2552: coopUseProfile === false assigns nothing, so coopProf keeps its default
  // #1815: a `botPersonality` choice from #1724 is not read; every bot match draws its personality.
  if (Array.isArray(st.playerNames)) st.playerNames.forEach((n: unknown, i: number) => { const name = i < 2 && n ? clipPlayerName(String(n)) : ''; if (name) out.playerNames[i] = name; });
  return out;
}

/** Writes exactly the fields of `defaultSettings()`, in its order; a new field needs no edit here. */
export function encodeSettings(s: Settings): string {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(defaultSettings()) as (keyof Settings)[]) out[k] = s[k];
  return JSON.stringify(out);
}

/** Seeds without per-tournament stats; the caller adds those. */
export function decodeTourPlayers(raw: string | null): TourPlayerSeed[] | null {
  const tp = parse(raw);
  if (!Array.isArray(tp)) return null;
  return tp.filter((p) => p && p.name).map((p) => ({
    name: clipPlayerName(String(p.name)) || FALLBACK_PLAYER_NAME,
    color: isColor(p.color) ? p.color : 'Orange',
    device: (p.device || 'wasd') as Device,
    profileId: p.profileId || (p.profile ? '__active' : null),
  }));
}

export function encodeTourPlayers(p: TourPlayerSeed[]): string {
  return JSON.stringify(p.map((x) => ({ name: x.name, color: x.color, device: x.device, profileId: x.profileId || null })));
}
