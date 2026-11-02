import { defaultSettings } from '../storage/settings-codec';
import type { Settings } from '../config/types';
import { applyBallChoice } from './session';
import type { AppState } from './state';

/** The audio module's mutable flag (audio/context `audio`); passed in to keep game/ free of audio imports. */
export interface MuteFlag { muted: boolean }

/**
 * Collect/apply walk the field list of `defaultSettings()`. A field lives on the session under its own name;
 * only `muted` (audio module), `tourFormat` (on `tour`) and `ballChoice` (also moves `ballStyle`) are placed elsewhere.
 */
const fields = (): (keyof Settings)[] => Object.keys(defaultSettings()) as (keyof Settings)[];

export function collectSettings(app: AppState, audio: MuteFlag): Settings {
  const s = app.session as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of fields()) out[k] = k === 'muted' ? audio.muted : k === 'tourFormat' ? app.session.tour.format : k === 'mode' && app.session.mode === 'online' ? app.session.online.prevMode : structuredClone(s[k]);   // 'online' is never saved
  return out as unknown as Settings;
}

export function applySettings(app: AppState, st: Settings, audio: MuteFlag): void {
  const s = app.session as unknown as Record<string, unknown>;
  for (const k of fields()) {
    const v = st[k];
    if (k === 'inputPreferences') s[k] = structuredClone(v);
    else if (k === 'muted') audio.muted = st.muted;
    else if (k === 'tourFormat') app.session.tour.format = st.tourFormat;
    else if (k === 'ballChoice') applyBallChoice(app, st.ballChoice);   // 'random' lässt ballStyle unberührt
    else if (Array.isArray(v)) (s[k] as unknown[]).splice(0, v.length, ...v);   // devs, playerNames, coopProf: Objekte bleiben erhalten
    else if (typeof v === 'object' && v !== null) Object.assign(s[k] as object, v);   // fx, custom
    else s[k] = v;
  }
}
