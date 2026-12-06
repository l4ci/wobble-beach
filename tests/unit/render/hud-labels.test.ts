import type { ParticipantLabel } from '../../../src/profile/participant-label';
import { describe, expect, it } from 'vitest';
import { hudLabels } from '../../../src/render/hud';

/** Mark as a token, so one string shows mark and text: `[DE] Volker (Lv 7)`, `[bot] Bob (Mittel)`. */
const show = (labels: readonly ParticipantLabel[]): string[] => labels.map(({ mark, text }) => (mark ? `[${mark.kind === 'bot' ? 'bot' : mark.code}] ` : '') + text);

const twoHumans = { mode: '2p', twoHumans: true, level: 1 } as const;
const vsBot = { mode: 'bot', twoHumans: false, level: 1 } as const;
const bots = { mode: 'bots', twoHumans: false, level: 1 } as const;
const on = true, purist = false;

describe('hudLabels', () => {
  it('human: flag, name unchanged, level', () => {
    expect(show(hudLabels(['Volker', 'Anna'], [7, 2], ['DE', 'AT'], twoHumans, on))).toEqual(['[DE] Volker (Lv 7)', '[AT] Anna (Lv 2)']);
  });
  it('tournament: side without a profile keeps the neutral flag', () => {
    expect(show(hudLabels(['Volker', 'Gast'], [7, null], ['DE', null], { ...twoHumans, mode: 'tournament' }, on))).toEqual(['[DE] Volker (Lv 7)', '[XX] Gast (Lv —)']);
  });
  it('local 2P: one guest hides flag and level for both', () => {
    expect(show(hudLabels(['Volker', 'Gast'], [7, null], ['DE', null], twoHumans, on))).toEqual(['Volker', 'Gast']);
    expect(show(hudLabels(['Gast', 'Volker'], [null, 7], [null, 'DE'], twoHumans, on))).toEqual(['Gast', 'Volker']);
  });
  it('online and tournament keep the placeholder', () => {
    expect(show(hudLabels(['Volker', 'Gast'], [7, null], ['DE', null], { mode: 'online', twoHumans: true, level: 1 }, on))).toEqual(['[DE] Volker (Lv 7)', '[XX] Gast (Lv —)']);
    expect(show(hudLabels(['Volker', 'Gast'], [7, null], ['DE', null], { mode: 'tournament', twoHumans: true, level: 1 }, on))).toEqual(['[DE] Volker (Lv 7)', '[XX] Gast (Lv —)']);
  });
  it('bot match: human without a profile shows only the name', () => {
    expect(show(hudLabels(['Gast', 'BeachBob'], [null, null], [null, null], vsBot, on))).toEqual(['Gast', '[bot] BeachBob (Mittel)']);
  });
  it('replay keeps the neutral flag (#283), also without level', () => {
    expect(show(hudLabels(['Volker', 'Anna'], [null, null], [null, null], twoHumans, false, true))).toEqual(['[XX] Volker', '[XX] Anna']);
    expect(show(hudLabels(['Volker', 'BeachBob'], [null, null], [null, null], vsBot, false, true))).toEqual(['[XX] Volker', '[bot] BeachBob (Mittel)']);
  });
  it('purist hides only the level, not the flag', () => {
    expect(show(hudLabels(['Volker', 'Anna'], [7, 2], ['DE', 'AT'], twoHumans, purist))).toEqual(['[DE] Volker', '[AT] Anna']);
  });
  it('bot: robot and difficulty, never flag or level', () => {
    expect(show(hudLabels(['Volker', 'BeachBob'], [7, 9], ['DE', 'FR'], vsBot, on))).toEqual(['[DE] Volker (Lv 7)', '[bot] BeachBob (Mittel)']);
  });
  it('bot vs bot: both with their actual difficulty', () => {
    expect(show(hudLabels(['BeachBob', 'SandAnna'], [7, 9], ['DE', 'FR'], { ...bots, level: 2 }, on))).toEqual(['[bot] BeachBob (Schwer)', '[bot] SandAnna (Schwer)']);
  });
});
