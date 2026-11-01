import type { Settings } from '../storage/types';
import { applyBallChoice } from './session';
import type { AppState } from './state';

/** The audio module's mutable flag (audio/context `audio`); passed in to keep game/ free of audio imports. */
export interface MuteFlag { muted: boolean }

export function collectSettings(app: AppState, audio: MuteFlag): Settings {
  const s = app.session;
  return { level: s.level, setsMode: s.setsMode, turbo: s.turbo, targetScore: s.targetScore, devs: [s.devs[0], s.devs[1]], playerColor: s.playerColor, botColorChoice: s.botColorChoice, muted: audio.muted, vibration: s.vibration, fx: Object.assign({}, s.fx), mode: s.mode, playerNames: [s.playerNames[0], s.playerNames[1]], tourFormat: s.tour.format, ballChoice: s.ballChoice, coopProf: [s.coopProf[0], s.coopProf[1]], custom: s.custom };
}

export function applySettings(app: AppState, st: Settings, audio: MuteFlag): void {
  const s = app.session;
  s.level = st.level; s.setsMode = st.setsMode; s.turbo = st.turbo; s.targetScore = st.targetScore;
  s.devs[0] = st.devs[0]; s.devs[1] = st.devs[1];
  s.playerColor = st.playerColor; s.botColorChoice = st.botColorChoice;
  audio.muted = st.muted; s.vibration = st.vibration;
  Object.assign(s.fx, st.fx);
  s.mode = st.mode; s.tour.format = st.tourFormat; s.custom = st.custom; s.coopProf = st.coopProf;
  applyBallChoice(app, st.ballChoice);   // 'random' lässt ballStyle unberührt
  s.playerNames[0] = st.playerNames[0]; s.playerNames[1] = st.playerNames[1];
}
