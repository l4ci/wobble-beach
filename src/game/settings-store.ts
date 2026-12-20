import { defaultSettings } from '../storage/settings-codec';
import { AUDIO_FIELDS, type AudioField, type Settings } from '../config/types';
import { chosenDevices, type AppState } from './state';

/** The audio module's mutable state (audio/context `audio`); passed in to keep game/ free of audio imports. */
export type MuteFlag = Pick<Settings, AudioField>;
const isAudioField = (k: keyof Settings): k is AudioField => (AUDIO_FIELDS as readonly string[]).includes(k);

/**
 * Collect/apply walk the field list of `defaultSettings()`. A field lives on the session under its own name;
 * only `AUDIO_FIELDS` (audio module) and `tourFormat` (on `tour`) are placed elsewhere.
 */
const fields = (): (keyof Settings)[] => Object.keys(defaultSettings()) as (keyof Settings)[];

export function collectSettings(app: AppState, audio: MuteFlag): Settings {
  const s = app.session as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of fields()) out[k] = isAudioField(k) ? audio[k] : k === 'tourFormat' ? app.session.tour.format : k === 'devs' ? chosenDevices(app.session) : k === 'mode' && app.session.attract ? app.session.attract.prevMode : k === 'mode' && app.session.mode === 'online' ? app.session.online.prevMode : structuredClone(s[k]);   // 'online' and the attract match's 'bots' are never saved; nor is a pad stand-in (#2715)
  return out as unknown as Settings;
}

export function applySettings(app: AppState, st: Settings, audio: MuteFlag): void {
  const s = app.session as unknown as Record<string, unknown>;
  for (const k of fields()) {
    const v = st[k];
    if (k === 'inputPreferences' || k === 'bindings' || k === 'padClaims') s[k] = structuredClone(v);   // nested: a shallow assign would alias; padClaims is absent on a fresh session, so no splice
    else if (isAudioField(k)) (audio as Record<AudioField, unknown>)[k] = st[k];
    else if (k === 'tourFormat') app.session.tour.format = st.tourFormat;
    else if (Array.isArray(v)) (s[k] as unknown[]).splice(0, v.length, ...v);   // devs, playerNames, coopProf: the objects are kept
    else if (typeof v === 'object' && v !== null) Object.assign(s[k] as object, v);   // fx, custom
    else s[k] = v;
  }
}
