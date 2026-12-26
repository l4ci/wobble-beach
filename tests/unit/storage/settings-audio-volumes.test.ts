import { describe, expect, it } from 'vitest';
import { decodeSettings, defaultSettings, encodeSettings } from '../../../src/storage/settings-codec';
import { audio, defaultMusicVolume } from '../../../src/audio/context';
import { MAX_VOLUME } from '../../../src/config/constants';

const D = defaultSettings();
const dec = (o: object) => decodeSettings(JSON.stringify(o), D);

/** The menu sound volume (#2299), the music volume (#2315) and the volume of background and crowd (#2880) are saved with the other settings, like the effects volume. */
describe.each([
  { field: 'uiVolume', issue: '#2299' },
  { field: 'musicVolume', issue: '#2315' },
  { field: 'ambienceVolume', issue: '#2880' },
] as const)('$field ($issue)', ({ field }) => {
  it('defaults to full, and a save from before the field loads full', () => {
    expect(D[field]).toBe(MAX_VOLUME);
    expect(dec({ muted: false })[field]).toBe(MAX_VOLUME);
    if (field !== 'ambienceVolume') expect(dec({ volume: 4 })[field]).toBe(MAX_VOLUME);
  });
  it('round-trips every step, zero included', () => {
    for (let v = 0; v <= MAX_VOLUME; v++) expect(decodeSettings(encodeSettings({ ...D, [field]: v }), D)[field]).toBe(v);
  });
  it('is independent of the effects volume', () => {
    const back = decodeSettings(encodeSettings({ ...D, volume: 2, [field]: 7 }), D);
    expect(back.volume).toBe(2);
    expect(back[field]).toBe(7);
  });
  it.each([-1, MAX_VOLUME + 1, 2.5, '5', null])('rejects %s as full', v => {
    expect(dec({ [field]: v })[field]).toBe(MAX_VOLUME);
  });
});

describe('background and crowd in a save from before the setting (#2880)', () => {
  it.each([[0, 0], [4, 4], [undefined, MAX_VOLUME], [99, MAX_VOLUME]])('effects volume %s starts it at %s: the crowd was as loud as the effects', (volume, start) => {
    expect(dec({ volume }).ambienceVolume).toBe(start);
  });
  it('a saved value wins over the effects volume', () => { expect(dec({ volume: 0, ambienceVolume: 6 }).ambienceVolume).toBe(6); });
});

describe('music volume default of a build (#2348)', () => {
  it('production starts with music on; only builds for the test suites start silent', () => {
    expect(defaultMusicVolume(false)).toBe(MAX_VOLUME);
    expect(defaultMusicVolume(true)).toBe(0);
    expect(defaultMusicVolume()).toBe(MAX_VOLUME);   // unit tests run like production: no WB_DEBUG_HOOK
    expect(audio.musicVolume).toBe(MAX_VOLUME);
    expect(D.musicVolume).toBe(MAX_VOLUME);   // storage holds no build flag: the server compiles it
  });
  it('a save without a valid music volume takes the default of its build', () => {
    const testDefaults = { ...D, musicVolume: defaultMusicVolume(true) };
    expect(decodeSettings(JSON.stringify({ volume: 4 }), testDefaults).musicVolume).toBe(0);
    expect(decodeSettings(JSON.stringify({ musicVolume: 7 }), testDefaults).musicVolume).toBe(7);
  });
});
