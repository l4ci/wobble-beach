import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../../../src/i18n';
import { accessibleParticipantLabel, participantLabel, participantLines, showLocalIdentity } from '../../../src/profile/participant-label';

const on = { showLevel: true }, purist = { showLevel: false };
afterEach(() => setLang('de'));

describe('participantLabel', () => {
  it('human: flag, raw name, level', () => {
    expect(participantLabel({ kind: 'human', name: 'Volker', country: 'DE', level: 4 }, on)).toEqual({ mark: { kind: 'flag', code: 'DE' }, text: 'Volker (Lv 4)' });
  });
  it('keeps the name case', () => {
    expect(participantLabel({ kind: 'human', name: 'aNNa', country: 'AT', level: 1 }, on)).toEqual({ mark: { kind: 'flag', code: 'AT' }, text: 'aNNa (Lv 1)' });
  });
  it('unknown country uses the neutral flag; unknown level is not invented', () => {
    expect(participantLabel({ kind: 'human', name: 'Gast', country: null, level: null }, on)).toEqual({ mark: { kind: 'flag', code: 'XX' }, text: 'Gast (Lv —)' });
    expect(participantLabel({ kind: 'human', name: 'Gast', country: 'ZZ', level: 3 }, on)).toEqual({ mark: { kind: 'flag', code: 'XX' }, text: 'Gast (Lv 3)' });
  });
  it('Purist hides the whole level suffix and keeps the flag', () => {
    expect(participantLabel({ kind: 'human', name: 'Volker', country: 'DE', level: 4 }, purist)).toEqual({ mark: { kind: 'flag', code: 'DE' }, text: 'Volker' });
    expect(participantLabel({ kind: 'human', name: 'Gast', country: null, level: null }, purist)).toEqual({ mark: { kind: 'flag', code: 'XX' }, text: 'Gast' });
  });
  it('bot: robot and localized difficulty only', () => {
    expect(participantLabel({ kind: 'bot', name: 'BeachBob', difficulty: 2 }, on)).toEqual({ mark: { kind: 'bot' }, text: 'BeachBob (Schwer)' });
    setLang('en');
    expect(participantLabel({ kind: 'bot', name: 'BeachBob', difficulty: 2 }, purist)).toEqual({ mark: { kind: 'bot' }, text: 'BeachBob (Hard)' });
  });
  it('very large valid level still formats', () => {
    expect(participantLabel({ kind: 'human', name: 'X', country: 'DE', level: 123456 }, on)).toEqual({ mark: { kind: 'flag', code: 'DE' }, text: 'X (Lv 123456)' });
  });
});

describe('no game-supplied emoji', () => {
  // Regional indicators, pictographs and the variation selector of the old neutral flag.
  const EMOJI = /[\u{1F1E6}-\u{1F1FF}\p{Extended_Pictographic}\u{FE0F}]/u;
  it.each([
    { kind: 'human', name: 'Volker', country: 'DE', level: 4 }, { kind: 'human', name: 'Gast', country: null, level: null },
    { kind: 'human', name: 'Alt', country: '🇩🇪 Deutschland', level: 2 }, { kind: 'bot', name: 'BeachBob', difficulty: 1 },
  ] as const)('%j', p => {
    for (const policy of [on, purist]) expect(participantLabel(p, policy).text).not.toMatch(EMOJI);
  });
  it('legacy emoji country values still resolve to their flag code', () => {
    expect(participantLabel({ kind: 'human', name: 'Alt', country: '🇩🇪 Deutschland', level: 2 }, on).mark).toEqual({ kind: 'flag', code: 'DE' });
    expect(participantLabel({ kind: 'human', name: 'Alt', country: '🇯🇵', level: 2 }, on).mark).toEqual({ kind: 'flag', code: 'JP' });
  });
});

describe('showIdentity: false (lokal, ein Gast)', () => {
  const hidden = { showLevel: true, showIdentity: false };
  it('zeigt nur den Namen, ohne Flagge und Level-Platzhalter', () => {
    expect(participantLabel({ kind: 'human', name: 'Volker', country: 'DE', level: 4 }, hidden)).toEqual({ mark: null, text: 'Volker' });
    expect(participantLabel({ kind: 'human', name: 'Gast', country: null, level: null }, hidden)).toEqual({ mark: null, text: 'Gast' });
  });
  it('gesprochen: kein „Land unbekannt“ und keine Stufe', () => {
    expect(accessibleParticipantLabel({ kind: 'human', name: 'Gast', country: null, level: null }, hidden)).toBe('Gast');
    expect(accessibleParticipantLabel({ kind: 'human', name: 'Volker', country: 'DE', level: 4 }, hidden)).toBe('Volker');
  });
  it('Bots bleiben unverändert', () => {
    expect(participantLabel({ kind: 'bot', name: 'BeachBob', difficulty: 2 }, hidden)).toEqual({ mark: { kind: 'bot' }, text: 'BeachBob (Schwer)' });
  });
});

describe('accessibleParticipantLabel', () => {
  it('spells out country and level without emoji', () => {
    expect(accessibleParticipantLabel({ kind: 'human', name: 'Volker', country: 'DE', level: 4 }, on)).toBe('Volker, Land: Deutschland, Stufe 4');
    setLang('en');
    expect(accessibleParticipantLabel({ kind: 'human', name: 'Volker', country: 'DE', level: 4 }, on)).toBe('Volker, country: Germany, level 4');
  });
  it('unknown values and Purist', () => {
    expect(accessibleParticipantLabel({ kind: 'human', name: 'G', country: null, level: null }, on)).toBe('G, Land unbekannt, Stufe nicht verfügbar');
    expect(accessibleParticipantLabel({ kind: 'human', name: 'G', country: 'DE', level: 4 }, purist)).toBe('G, Land: Deutschland');
  });
  it('bot', () => {
    expect(accessibleParticipantLabel({ kind: 'bot', name: 'Bob', difficulty: 0 }, on)).toBe('Bot, Bob, Leicht');
  });
});

describe('showLocalIdentity', () => {
  it.each([
    ['2p', [true, true], true], ['2p', [true, false], false], ['bot', [false], false], ['bot', [true], true],
    ['online', [false, false], true], ['tournament', [true, false], true], ['bots', [], true],
  ] as const)('%s %j -> %s', (mode, has, want) => { expect(showLocalIdentity(mode, has)).toBe(want); });
});

describe('participantLines (VS bar: name line and detail line, #1441)', () => {
  it('splits a human into flag + name and the level as its own line', () => {
    expect(participantLines({ kind: 'human', name: 'Volker', country: 'DE', level: 1 }, on)).toEqual({ mark: { kind: 'flag', code: 'DE' }, name: 'Volker', detail: 'Lv 1' });
    expect(participantLines({ kind: 'human', name: 'Gast', country: null, level: null }, on)).toEqual({ mark: { kind: 'flag', code: 'XX' }, name: 'Gast', detail: 'Lv —' });
  });
  it('bot: robot + name, difficulty as detail', () => {
    expect(participantLines({ kind: 'bot', name: 'Asynchroner Prakti', difficulty: 1 }, on)).toEqual({ mark: { kind: 'bot' }, name: 'Asynchroner Prakti', detail: 'Mittel' });
  });
  it('no detail line in Purist or for a profile-less local side', () => {
    expect(participantLines({ kind: 'human', name: 'Volker', country: 'DE', level: 4 }, purist).detail).toBeNull();
    expect(participantLines({ kind: 'human', name: 'Volker', country: 'DE', level: 4 }, { showLevel: true, showIdentity: false })).toEqual({ mark: null, name: 'Volker', detail: null });
  });
  it('joins back to the one-line label', () => {
    for (const p of [{ kind: 'human', name: 'Volker', country: 'DE', level: 4 }, { kind: 'bot', name: 'Bob', difficulty: 0 }] as const) {
      const l = participantLines(p, on);
      expect(participantLabel(p, on)).toEqual({ mark: l.mark, text: `${l.name} (${l.detail})` });
    }
  });
});
