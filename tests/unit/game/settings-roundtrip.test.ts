import { weeklyEventAt } from '@wobble/shared/protocol';
import { selectWeeklyEvent } from '../../../src/game/weekly-event';
import { clearMatchVariant } from '../../../src/game/match-variant';
import { matchConfig } from '../../../src/game/session';
import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { applySettings, collectSettings, type MuteFlag } from '../../../src/game/settings-store';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { defaultSettings } from '../../../src/storage/settings-codec';
import { seededRng } from '../../../src/sim/rng';
import { CUSTOM_DEFAULT, effTarget, targetScore } from '../../../src/config/rules';
import type { Settings } from '../../../src/config/types';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';

const newApp = () => createAppState({ createFxState, rng: seededRng(7) });

/** Every field differs from its default, so a field missing in any mirror breaks the round-trip. */
const CHANGED: Settings = {
  inputPreferences: { version: 1, choices: { guest: ["arrows"] }, recovery: {}, deleted: [] },
  level: 2, setsMode: 3, turbo: true,
  accountNudgeLastShown: 1793880000000,
  fullscreenOffered: true,
  padClaims: ['Pad A', 'Pad B'],
  newsRead: ["hello-world"],
  devs: ['wasd', 'mouse'],
  playerColor: 'Blau', botColorChoice: 'Rot',
  muted: true, volume: 4, ambienceVolume: 2, uiVolume: 3, musicVolume: 6, pointSound: 'bubup', vibration: false, touchJump: 'stick', touchFixed: false, touchAutoHide: true, tiltSensitivity: 8, purist: true, lang: 'en',
  fx: { gimmicks: false, clouds: false, sun: false, sea: false, shadows: false, particles: false, fps: true, screenShake: false },
  mode: 'tournament',
  playCounts: { bot: 2, online: 4, '2p': 1, tournament: 3, bots: 0, event: 5, career: 0 },
  lastPlayedMode: 'online',
  playerNames: ['Anna', 'Bob'],
  tourFormat: 'double',
  coopProf: ['p1', 'p2'],
  custom: { ...CUSTOM_DEFAULT, on: true, points: 21 },
  bindings: { wasd: { ...DEFAULT_BINDINGS.wasd, jump: 'KeyJ' }, arrows: { ...DEFAULT_BINDINGS.arrows }, pad: { ...DEFAULT_BINDINGS.pad, jump: 2 } },
};

describe('settings: one source, round-trip collect → encode → decode → apply', () => {
  it('CHANGED differs from the default in every field', () => {
    const d = defaultSettings() as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(CHANGED)) expect(v, k).not.toEqual(d[k]);
  });

  it('collectSettings returns exactly the fields of defaultSettings (targetScore is derived, not a field)', () => {
    const app = newApp();
    expect(Object.keys(collectSettings(app, { muted: false, volume: 10, ambienceVolume: 10, uiVolume: 10, musicVolume: 10 })).sort()).toEqual(Object.keys(defaultSettings()).sort());
    expect('targetScore' in defaultSettings()).toBe(false);
  });

  it('a fresh session matches the defaults (except the random names)', () => {
    const app = newApp();
    const audio: MuteFlag = { muted: false, volume: 10, ambienceVolume: 10, uiVolume: 10, musicVolume: 10 };
    expect({ ...collectSettings(app, audio), playerNames: ['', ''] }).toEqual(defaultSettings());
  });

  it('every field survives the trip through the MemoryRepository', async () => {
    const src = newApp(); const srcAudio: MuteFlag = { muted: false, volume: 10, ambienceVolume: 10, uiVolume: 10, musicVolume: 10 };
    applySettings(src, CHANGED, srcAudio);
    expect(srcAudio.muted).toBe(true);
    expect(src.session.tour.format).toBe('double');

    const repo = new MemoryRepository(() => 'id');
    await repo.saveSettings(collectSettings(src, srcAudio), []);
    const loaded = await repo.loadSettings(collectSettings(newApp(), { muted: false, volume: 10, ambienceVolume: 10, uiVolume: 10, musicVolume: 10 }));

    const dst = newApp(); const dstAudio: MuteFlag = { muted: false, volume: 10, ambienceVolume: 10, uiVolume: 10, musicVolume: 10 };
    applySettings(dst, loaded!, dstAudio);
    expect(collectSettings(dst, dstAudio)).toEqual(CHANGED);
    expect(dst.session.ballBySide).toEqual(['ball:logo', 'ball:logo']); // device settings cannot override equipment
  });

  it('apply mutates devs/fx/playerNames in place (screens hold the objects)', () => {
    const app = newApp(); const { devs, fx, playerNames } = app.session;
    applySettings(app, CHANGED, { muted: false, volume: 10, ambienceVolume: 10, uiVolume: 10, musicVolume: 10 });
    expect(app.session.devs).toBe(devs); expect(app.session.fx).toBe(fx); expect(app.session.playerNames).toBe(playerNames);
    expect(devs).toEqual(['wasd', 'mouse']);
  });

  it('replaces the input map so removed identities cannot survive settings apply', () => {
    const app = newApp();
    app.session.inputPreferences.choices['profile:deleted'] = ['wasd'];
    applySettings(app, CHANGED, { muted: false, volume: 10, ambienceVolume: 10, uiVolume: 10, musicVolume: 10 });
    expect(app.session.inputPreferences.choices).toEqual({ guest: ['arrows'] });
    app.session.inputPreferences.choices.guest = ['mouse'];
    expect(CHANGED.inputPreferences.choices.guest).toEqual(['arrows']);
  });

  it('copies the bindings table: editing the session never changes the applied settings (#838)', () => {
    const app = newApp();
    applySettings(app, CHANGED, { muted: false, volume: 10, ambienceVolume: 10, uiVolume: 10, musicVolume: 10 });
    expect(app.session.bindings).toEqual(CHANGED.bindings);
    app.session.bindings.wasd.jump = 'KeyK';
    expect(CHANGED.bindings.wasd.jump).toBe('KeyJ');
    applySettings(app, defaultSettings(), { muted: false, volume: 10, ambienceVolume: 10, uiVolume: 10, musicVolume: 10 });
    app.session.bindings.pad.jump = 5;   // a frozen default table would throw here
    expect(app.session.bindings.pad.jump).toBe(5);
  });
});

describe('targetScore is derived from turbo', () => {
  it('10 in turbo, else 15; effTarget uses it, custom overrides', () => {
    expect(targetScore(true)).toBe(10);
    expect(targetScore(false)).toBe(15);
    const r = { mode: 'bot' as const, custom: { ...CUSTOM_DEFAULT, points: 7 }, setsMode: 1 as const };
    expect(effTarget({ ...r, turbo: true })).toBe(10);
    expect(effTarget({ ...r, turbo: false })).toBe(15);
    expect(effTarget({ ...r, mode: '2p', custom: { ...r.custom, on: true }, turbo: false })).toBe(7);
  });
});

it.each([0, 1, 2])('event difficulty %i never replaces the ordinary difficulty in an unrelated settings save', async level => {
  const app = newApp(), audio = { muted: false, volume: 10, ambienceVolume: 10, uiVolume: 10, musicVolume: 10 };
  app.session.level = (level + 1) % 3;
  const ordinaryLevel = app.session.level;
  selectWeeklyEvent(app.session, weeklyEventAt(1767571200000), level);
  expect(matchConfig(app).level).toBe(level);
  expect(app.session.level).toBe(ordinaryLevel);
  app.session.vibration = false;
  const settings = collectSettings(app, audio);
  expect(settings.level).toBe(ordinaryLevel);
  expect(Object.keys(settings).sort()).toEqual(Object.keys(defaultSettings()).sort());
  const repo = new MemoryRepository(() => 'event-settings');
  await repo.saveSettings(settings, []);
  const loaded = await repo.loadSettings(defaultSettings());
  expect(loaded?.level).toBe(ordinaryLevel);
  applySettings(app, { ...settings, level: 2 }, audio);
  expect(matchConfig(app).level).toBe(level);
  clearMatchVariant(app.session);
  expect(matchConfig(app).level).toBe(2);
});
