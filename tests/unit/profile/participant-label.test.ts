import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../../../src/i18n';
import { accessibleParticipantLabel, participantLabel, showLocalIdentity } from '../../../src/profile/participant-label';

const on = { showLevel: true }, purist = { showLevel: false };
afterEach(() => setLang('de'));

describe('participantLabel', () => {
  it('human: flag, raw name, level', () => {
    expect(participantLabel({ kind: 'human', name: 'Volker', country: 'DE', level: 4 }, on)).toBe('🇩🇪 Volker (Lv 4)');
  });
  it('keeps the name case', () => {
    expect(participantLabel({ kind: 'human', name: 'aNNa', country: 'AT', level: 1 }, on)).toBe('🇦🇹 aNNa (Lv 1)');
  });
  it('unknown country uses the neutral flag; unknown level is not invented', () => {
    expect(participantLabel({ kind: 'human', name: 'Gast', country: null, level: null }, on)).toBe('🏳️ Gast (Lv —)');
    expect(participantLabel({ kind: 'human', name: 'Gast', country: 'ZZ', level: 3 }, on)).toBe('🏳️ Gast (Lv 3)');
  });
  it('Purist hides the whole level suffix and keeps the flag', () => {
    expect(participantLabel({ kind: 'human', name: 'Volker', country: 'DE', level: 4 }, purist)).toBe('🇩🇪 Volker');
    expect(participantLabel({ kind: 'human', name: 'Gast', country: null, level: null }, purist)).toBe('🏳️ Gast');
  });
  it('bot: robot and localized difficulty only', () => {
    expect(participantLabel({ kind: 'bot', name: 'BeachBob', difficulty: 2 }, on)).toBe('🤖 BeachBob (Schwer)');
    setLang('en');
    expect(participantLabel({ kind: 'bot', name: 'BeachBob', difficulty: 2 }, purist)).toBe('🤖 BeachBob (Hard)');
  });
  it('very large valid level still formats', () => {
    expect(participantLabel({ kind: 'human', name: 'X', country: 'DE', level: 123456 }, on)).toBe('🇩🇪 X (Lv 123456)');
  });
});

describe('showIdentity: false (lokal, ein Gast)', () => {
  const hidden = { showLevel: true, showIdentity: false };
  it('zeigt nur den Namen, ohne Flagge und Level-Platzhalter', () => {
    expect(participantLabel({ kind: 'human', name: 'Volker', country: 'DE', level: 4 }, hidden)).toBe('Volker');
    expect(participantLabel({ kind: 'human', name: 'Gast', country: null, level: null }, hidden)).toBe('Gast');
  });
  it('gesprochen: kein „Land unbekannt“ und keine Stufe', () => {
    expect(accessibleParticipantLabel({ kind: 'human', name: 'Gast', country: null, level: null }, hidden)).toBe('Gast');
    expect(accessibleParticipantLabel({ kind: 'human', name: 'Volker', country: 'DE', level: 4 }, hidden)).toBe('Volker');
  });
  it('Bots bleiben unverändert', () => {
    expect(participantLabel({ kind: 'bot', name: 'BeachBob', difficulty: 2 }, hidden)).toBe('🤖 BeachBob (Schwer)');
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
