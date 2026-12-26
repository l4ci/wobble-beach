import { expect, it } from 'vitest';
import { decodeSettings, defaultSettings, encodeSettings } from '../../../src/storage/settings-codec';
import { createAppState } from '../../../src/game/state';
import { applySettings, collectSettings } from '../../../src/game/settings-store';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { KvRepository } from '../../../src/storage/kv-repository';

it('remembers that fullscreen was offered through codec and live settings saves', () => {
  const settings = { ...defaultSettings(), fullscreenOffered: true as const };
  const restored = decodeSettings(encodeSettings(settings), defaultSettings());
  expect(restored).toHaveProperty('fullscreenOffered', true);
  const app = createAppState({ createFxState, rng: seededRng(7) });
  applySettings(app, restored, { muted: false, volume: 10, ambienceVolume: 10, uiVolume: 10, musicVolume: 10 });
  expect(collectSettings(app, { muted: false, volume: 10, ambienceVolume: 10, uiVolume: 10, musicVolume: 10 })).toHaveProperty('fullscreenOffered', true);
});

it('keeps old settings bytes and rejects malformed fullscreen offer markers', () => {
  for (const value of [undefined, false, 'true', 1, null]) {
    const decoded = decodeSettings(JSON.stringify({ fullscreenOffered: value }), defaultSettings());
    expect(JSON.parse(encodeSettings(decoded))).not.toHaveProperty('fullscreenOffered');
  }
});

it('a stale tab cannot erase the device-wide fullscreen offer marker', async () => {
  const data = new Map<string, string>();
  const kv = { get: (key: string) => data.get(key) ?? null, set: (key: string, value: string) => { data.set(key, value); }, remove: (key: string) => { data.delete(key); } };
  const first = new KvRepository(kv, () => 'id'), other = new KvRepository(kv, () => 'id');
  await first.saveSettings({ ...defaultSettings(), fullscreenOffered: true }, []);
  await other.saveSettings({ ...defaultSettings(), muted: true }, []);
  expect(await first.loadSettings()).toHaveProperty('fullscreenOffered', true);
  expect(await first.loadSettings()).toHaveProperty('muted', true);
});
