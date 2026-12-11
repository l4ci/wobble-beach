import { describe, expect, it } from 'vitest';
import { decodeSettings, defaultSettings, encodeSettings } from '../../../src/storage/settings-codec';
import { MAX_VOLUME } from '../../../src/config/constants';

const D = defaultSettings();
const dec = (o: object) => decodeSettings(JSON.stringify(o), D);

/** The menu sound volume (#2299) and the music volume (#2315) are saved with the other settings, like the effects volume. */
describe.each([
  { field: 'uiVolume', issue: '#2299' },
  { field: 'musicVolume', issue: '#2315' },
] as const)('$field ($issue)', ({ field }) => {
  it('defaults to full, and a save from before the field loads full', () => {
    expect(D[field]).toBe(MAX_VOLUME);
    expect(dec({ volume: 4 })[field]).toBe(MAX_VOLUME);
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
