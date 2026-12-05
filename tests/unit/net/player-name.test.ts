import { describe, expect, it } from 'vitest';
import { parseClientMsg } from '@wobble/shared/protocol';
import { parseCosmetics } from '../../../src/net/handshake';
import { normProfile } from '../../../src/storage/profile-codec';
import { decodeSettings, decodeTourPlayers, defaultSettings } from '../../../src/storage/settings-codec';

const viaSignal = (name: string): string | undefined => {
  const msg = parseClientMsg(JSON.stringify({ t: 'create', name }));
  return msg?.t === 'create' ? msg.name : undefined;
};
const viaHandshake = (name: string): string | undefined =>
  parseCosmetics({ ball: 'ball:logo', name, color: 'Orange', skin: { id: 'bumps', parts: [] } })?.name;
const viaProfile = (name: string): string | undefined => normProfile({ id: 'p1', name }, () => 'new')?.name;
const viaSettings = (name: string): string => decodeSettings(JSON.stringify({ playerNames: [name, 'B'] }), defaultSettings()).playerNames[0];
const viaTour = (name: string): string | undefined => decodeTourPlayers(JSON.stringify([{ name }]))?.[0]?.name;

describe('one player-name rule (#2006)', () => {
  it.each([
    ['\u202Eevil', 'evil'],
    ['  Vol\u0000ker\n ', 'Volker'],
    ['A\u2066B\u2069C\u2028', 'ABC'],
    ['Ada', 'Ada'],
    ['Éلي 😀', 'Éلي 😀'],
    ['abcdefghijklmnopqr', 'abcdefghijklmnopqr'],
  ])('handshake, signal and codecs give %j the same name', (raw, clean) => {
    expect(viaSignal(raw)).toBe(clean);
    expect(viaHandshake(raw)).toBe(clean);
    expect(viaProfile(raw)).toBe(clean);
    expect(viaSettings(raw)).toBe(clean);
    expect(viaTour(raw)).toBe(clean);
  });

  it('refuses a hello whose name is empty after cleaning or longer than the limit', () => {
    expect(viaHandshake('\u202E\u0000')).toBeUndefined();
    expect(viaHandshake('a'.repeat(19))).toBeUndefined();
    expect(viaSignal('a'.repeat(19))).toBeUndefined();
  });

  it('cuts an over-long stored name to the limit after cleaning', () => {
    expect(viaProfile('\u202E' + 'a'.repeat(20))).toBe('a'.repeat(18));
    expect(viaSettings('\u202E' + 'a'.repeat(20))).toBe('a'.repeat(18));
  });
});
