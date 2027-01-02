import { describe, expect, it } from 'vitest';
import { decodeSettings, decodeTourPlayers, defaultSettings, encodeSettings, encodeTourPlayers } from '../../../src/storage/settings-codec';
import { fixture } from './fixtures';
import { DEFAULT_BINDINGS, cloneBindings, type Bindings } from '../../../src/config/bindings';

const D = defaultSettings();
const dec = (o: object) => decodeSettings(JSON.stringify(o), D);

describe('decodeSettings', () => {
  it('pointSound: default whistle, old data loads as whistle, valid styles round-trip, unknown falls back', () => {
    expect(D.pointSound).toBe('whistle');
    expect(dec({ level: 1 }).pointSound).toBe('whistle');
    for (const pointSound of ['whistle', 'bell', 'bubup'] as const) expect(decodeSettings(encodeSettings({ ...D, pointSound }), D).pointSound).toBe(pointSound);
    expect(dec({ pointSound: 'horn' }).pointSound).toBe('whistle');
    expect(dec({ pointSound: 3 }).pointSound).toBe('whistle');
  });
  it.each([1, 3, 5] as const)('round-trips regular format %s independently of the Custom draft', setsMode => {
    const settings = { ...D, setsMode, custom: { ...D.custom, on: false, sets: 3 } };
    expect(decodeSettings(encodeSettings(settings), D)).toEqual(settings);
  });
  it.each([0, 2, 4, 7, '5', null])('rejects unsupported regular format %s', setsMode => {
    expect(dec({ setsMode }).setsMode).toBe(D.setsMode);
  });
  it('retains the versioned local input map with canonical nonempty choices', () => {
    expect(dec({ inputPreferences: { version: 1, choices: { 'profile:p': ['arrows', 'mouse', 'mouse'], guest: [] }, recovery: {}, deleted: [] } })).toMatchObject({
      inputPreferences: { version: 1, choices: { 'profile:p': ['mouse', 'arrows'] }, recovery: {}, deleted: [] },
    });
  });
  it('lang: default null (browser decides), only known languages survive encode/decode', () => {
    expect(D.lang).toBeNull();
    expect(dec({ level: 1 }).lang).toBeNull();
    expect(dec({ lang: 'en' }).lang).toBe('en');
    expect(dec({ lang: 'de' }).lang).toBe('de');
    expect(dec({ lang: 'xx' }).lang).toBeNull();
    // Every public language survives a reload; an unknown code still falls back to null.
    expect(dec({ lang: 'es' }).lang).toBe('es');
    expect(dec({ lang: 'it' }).lang).toBe('it');
    expect(dec({ lang: 'fr' }).lang).toBe('fr');
    expect(dec({ lang: 'pl' }).lang).toBe('pl');
    expect(dec({ lang: 'tr' }).lang).toBe('tr');
    expect(dec({ lang: 'da' }).lang).toBe('da');
    expect(dec({ lang: 5 }).lang).toBeNull();
    expect(decodeSettings(encodeSettings({ ...D, lang: 'en' }), D).lang).toBe('en');
    expect(decodeSettings(encodeSettings({ ...D, lang: 'es' }), D).lang).toBe('es');
  });
  it('padClaims (#2571): absent until the first claim, old saves keep their bytes, junk decodes to absent, a claim round-trips', () => {
    const claims = ['Pad A', 'Pad B'] as [string, string];
    expect(decodeSettings(encodeSettings({ ...D, padClaims: claims }), D).padClaims, "expected padClaims to equal ['Pad A', 'Pad B']").toEqual(['Pad A', 'Pad B']);
    expect(D.padClaims).toBeUndefined();
    expect(encodeSettings(D)).not.toContain('padClaims');
    const old = JSON.stringify({ ...JSON.parse(encodeSettings(D)) });
    expect(encodeSettings(decodeSettings(old, D))).toBe(old);
    for (const junk of ['Pad A', ['Pad A'], ['Pad A', 'Pad B', 'Pad C'], ['Pad A', 3], [null, 'Pad B'], ['', 'Pad B'], { 0: 'Pad A', 1: 'Pad B' }, null, ['x'.repeat(257), 'Pad B']]) {
      expect(dec({ padClaims: junk }).padClaims, JSON.stringify(junk)).toBeUndefined();
    }
  });
  it('noSpectators (#2895): absent = friends may watch, old saves keep their bytes, only true is the choice', () => {
    expect(encodeSettings(D)).not.toContain('noSpectators');
    for (const junk of [undefined, false, 'none', 1, null]) expect(dec({ level: 1, noSpectators: junk }).noSpectators).toBeUndefined();
    expect(decodeSettings(encodeSettings({ ...D, noSpectators: true }), D).noSpectators).toBe(true);
  });
  it('viewZoom (#1559): absent = Default, old saves keep their bytes, out-of-range values clamp to 0.5..1, junk falls back, a factor round-trips', () => {
    expect(D.viewZoom).toBeUndefined();
    expect(encodeSettings(D)).not.toContain('viewZoom');
    expect(dec({ level: 1 }).viewZoom).toBeUndefined();
    expect(dec({ viewZoom: 0.72 }).viewZoom).toBe(0.72);
    expect(dec({ viewZoom: 0.5 }).viewZoom).toBe(0.5);
    for (const low of [0.49, 0, -1]) expect(dec({ viewZoom: low }).viewZoom).toBe(0.5);
    // Default (and anything above it) is stored as absent.
    for (const high of [1, 1.01, 2]) expect(dec({ viewZoom: high }).viewZoom).toBeUndefined();
    // JSON turns NaN and Infinity into null; strings and booleans are junk too.
    for (const junk of [NaN, Infinity, '0.7', null, true]) expect(dec({ viewZoom: junk }).viewZoom).toBeUndefined();
    expect(decodeSettings(encodeSettings({ ...D, viewZoom: 0.6 }), D).viewZoom).toBe(0.6);
  });
  it('purist: default off, an old record without the field loads off, true survives encode/decode', () => {
    expect(D.purist).toBe(false);
    expect(dec({ level: 1 }).purist).toBe(false);
    expect(dec({ purist: true }).purist).toBe(true);
    expect(dec({ purist: 'ja' }).purist).toBe(false);
    expect(decodeSettings(encodeSettings({ ...D, purist: true }), D).purist).toBe(true);
  });
  it('fx.screenShake (#2409): on by default, a save without the field reads as on, off and on survive encode/decode, junk keeps the default', () => {
    expect(D.fx.screenShake).toBe(true);
    const { screenShake: _omit, ...oldFx } = D.fx;
    expect(dec({ fx: oldFx }).fx.screenShake).toBe(true);
    expect(dec({ fx: { sun: false } }).fx.screenShake).toBe(true);
    expect(dec({ fx: { screenShake: 'no' } }).fx.screenShake).toBe(true);
    expect(decodeSettings(encodeSettings({ ...D, fx: { ...D.fx, screenShake: false } }), D).fx.screenShake).toBe(false);
    expect(decodeSettings(encodeSettings({ ...D, fx: { ...D.fx, screenShake: true } }), D).fx.screenShake).toBe(true);
  });
  it('preserves historical settings while discarding the obsolete global ball override', () => {
    const raw = fixture('settings-current.json');
    const { ballChoice: _obsolete, touchFixed: _fixed, touchAutoHide: _hide, ...retained } = JSON.parse(raw);   // and the retired touch switches
    expect(JSON.parse(encodeSettings(decodeSettings(raw, D)))).toEqual({ ...retained, playCounts: D.playCounts, lastPlayedMode: null, bindings: D.bindings, ambienceVolume: retained.volume, uiVolume: D.uiVolume, musicVolume: D.musicVolume, fx: { ...retained.fx, screenShake: true },
      custom: { ...retained.custom, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 } });   // the fixture predates #838, #1691 to #1698, #1967, #2299, #2315 and #2409: today's keys
  });
  it('coopUseProfile:false without coopProf keeps the default (legacy 2552)', () => {
    expect(decodeSettings(fixture('settings-v1-coopUseProfile-false.json'), D).coopProf).toEqual(D.coopProf);
  });
  it('missing coopUseProfile -> [__active, null]', () => {
    expect(dec({ level: 1 }).coopProf).toEqual(['__active', null]);
  });
  it('invalid level keeps default', () => {
    expect(dec({ level: 99 }).level).toBe(D.level);
    expect(dec({ level: 'x' }).level).toBe(D.level);
  });
  it('names cut to 18 chars', () => {
    expect(dec({ playerNames: ['x'.repeat(30), 'Bo'] }).playerNames).toEqual(['x'.repeat(18), 'Bo']);
  });
  it('empty names keep the defaults', () => {
    const d = { ...D, playerNames: ['A', 'B'] as [string, string] };
    expect(decodeSettings(JSON.stringify({ playerNames: ['', 'C'] }), d).playerNames).toEqual(['A', 'C']);
  });
  it('invalid JSON returns defaults', () => {
    expect(decodeSettings('{nope', D)).toEqual(D);
    expect(decodeSettings(null, D)).toEqual(D);
  });
  it('accepts the newer colour names and rejects unknown ones', () => {
    expect(dec({ playerColor: 'Schwarz', botColorChoice: 'Hellblau' })!).toMatchObject({ playerColor: 'Schwarz', botColorChoice: 'Hellblau' });
    expect(dec({ botColorChoice: 'Kariert' })!.botColorChoice).toBe(D.botColorChoice);
    expect(decodeTourPlayers(JSON.stringify([{ name: 'A', color: 'Navy' }, { name: 'B', color: 'Kariert' }]))!.map(p => p.color)).toEqual(['Navy', 'Orange']);
  });
  it('validates ballChoice, colors, mode, fx', () => {
    for (const ballChoice of [0, 5, 13, 14, 15, -1, 1.5, 'random']) {
      expect(dec({ ballChoice })).not.toHaveProperty('ballChoice');
    }
    expect(dec({ playerColor: 'Nope' }).playerColor).toBe('Orange');
    expect(dec({ mode: 'x' }).mode).toBe('bot');
    expect(dec({ fx: { sun: false, sea: 'no' } }).fx).toEqual({ ...D.fx, sun: false });
  });
  it('defaults invalid custom fields while retaining valid rules and other settings', () => {
    expect(dec({ level: 2, muted: true, custom: { on: false, gravity: 2, speed: 1.5, deuce: false, time: 90 } })).toEqual({
      ...D, level: 2, muted: true,
      custom: { ...D.custom, on: false, gravity: 1, speed: 1.5, deuce: false, time: 90 },
    });
  });
  it('reads a saved Moon gravity of 0.55 (before #2492) as 0.7 and keeps the other rules', () => {
    expect(dec({ custom: { on: true, gravity: 0.55, ball: 1.6, points: 21 } }).custom).toEqual({ ...D.custom, on: true, gravity: 0.7, ball: 1.6, points: 21 });
    // Only the retired Moon value maps: 0.55 in another field and other gravities stay invalid.
    expect(dec({ custom: { ball: 0.55, gravity: 0.56 } }).custom).toEqual(D.custom);
  });
  it('round-trips a valid Custom draft with every rule changed', () => {
    const settings = { ...D, custom: {
      on: true, speed: 0.75, sets: 5, points: 21, deuce: false, gravity: 0.7, ball: 1.6, touches: 99,
      net: 0.7, bounce: 0.8, blob: 0.75, golden: true, time: 120, catchup: true, speedup: true, jump: 1.25, arena: 8, daytime: 4,
    } };
    expect(decodeSettings(encodeSettings(settings), D)).toEqual(settings);
  });
  it.each([{ on: 'true' }, { speed: '1' }, { deuce: 0 }, { gravity: null }, { net: 2 }, { time: 30 }])(
    'defaults invalid custom choices and types: %j', custom => {
      expect(dec({ custom }).custom).toEqual(D.custom);
    },
  );
});

describe('tour players', () => {
  it('old profile flag -> __active, fallbacks applied', () => {
    const seeds = decodeTourPlayers(fixture('tourPlayers-old-profile-flag.json'));
    expect(seeds).toEqual([
      { name: 'Anna', color: 'Orange', device: 'wasd', profileId: '__active' },
      { name: 'Ben', color: 'Blau', device: 'arrows', profileId: null },
    ]);
  });
  it('applies fallbacks and drops nameless entries; non-array -> null', () => {
    expect(decodeTourPlayers(JSON.stringify([{ name: 'A', color: 'zz' }, { color: 'Rot' }, null]))).toEqual([{ name: 'A', color: 'Orange', device: 'wasd', profileId: null }]);
    expect(decodeTourPlayers('5')).toBeNull();
    expect(decodeTourPlayers(null)).toBeNull();
  });
  it('tournament players with device "tilt" survive encode/decode (#132)', () => {
    const raw = JSON.stringify([{ name: 'A', color: 'Rot', device: 'tilt', profileId: null }]);
    expect(decodeTourPlayers(raw)![0].device).toBe('tilt');
    expect(encodeTourPlayers(decodeTourPlayers(raw)!)).toBe(raw);
  });
  it('encode round-trips', () => {
    const raw = JSON.stringify([{ name: 'A', color: 'Rot', device: 'touch', profileId: 'p1' }]);
    expect(encodeTourPlayers(decodeTourPlayers(raw)!)).toBe(raw);
  });
});

describe('touchJump (#131)', () => {
  it('default "button"; an old record and unknown values load as "button"; "stick" survives encode/decode', () => {
    expect(D.touchJump).toBe('button');
    expect(dec({ level: 1 }).touchJump).toBe('button');
    expect(dec({ touchJump: 'foo' }).touchJump).toBe('button');
    expect(dec({ touchJump: 'stick' }).touchJump).toBe('stick');
    expect(decodeSettings(encodeSettings({ ...D, touchJump: 'stick' }), D).touchJump).toBe('stick');
  });
});

describe('retired touch switches (#3326)', () => {
  it('reads a save that holds "Fixed controls" and "Auto-hide controls" and drops both', () => {
    const old = dec({ level: 2, touchFixed: false, touchAutoHide: true, touchJump: 'stick' });
    expect(old).toMatchObject({ level: 2, touchJump: 'stick' });
    expect(old).not.toHaveProperty('touchFixed');
    expect(old).not.toHaveProperty('touchAutoHide');
    expect(encodeSettings(old)).not.toMatch(/touchFixed|touchAutoHide/);
  });

  it('writes a save that 0.43.0 reads as fixed and visible', () => {
    const saved = JSON.parse(encodeSettings(D)) as Record<string, unknown>;
    // The two lines of the 0.43.0 codec.
    expect({ touchFixed: saved.touchFixed !== false, touchAutoHide: saved.touchAutoHide === true }).toEqual({ touchFixed: true, touchAutoHide: false });
  });
});

describe('mode online (AC-8)', () => {
  it('is never loaded from the settings', () => {
    const d = defaultSettings();
    expect(decodeSettings('{"mode":"online"}', d).mode).toBe(d.mode);
  });
});


describe('device-wide tilt sensitivity', () => {
  it('defaults to 5 and rejects missing/invalid stored values instead of clamping them', () => {
    expect(D.tiltSensitivity).toBe(5);
    for (const value of [undefined, null, '', '7', true, 0, 11, -1, 5.5, NaN, Infinity]) {
      expect(dec({ tiltSensitivity: value }).tiltSensitivity).toBe(5);
    }
  });
  it('persists every integer from 1 through 10', () => {
    for (let value = 1; value <= 10; value++) {
      expect(decodeSettings(encodeSettings({ ...D, tiltSensitivity: value }), D).tiltSensitivity).toBe(value);
    }
  });
});

describe('account nudge timestamp', () => {
  it('migrates missing/invalid timestamps to zero and round-trips a shown time', () => {
    for (const value of [undefined, null, '', '123', true, -1, 1.5, Infinity]) {
      expect(dec({ accountNudgeLastShown: value })).toHaveProperty('accountNudgeLastShown', 0);
    }
    const settings = { ...D, accountNudgeLastShown: 1793880000000 };
    expect(decodeSettings(encodeSettings(settings), D)).toHaveProperty('accountNudgeLastShown', 1793880000000);
  });
});

describe('newsRead', () => {
  it('defaults to an empty list and survives old data', () => {
    expect(D.newsRead).toEqual([]);
    expect(dec({ level: 1 }).newsRead).toEqual([]);
  });
  it('round-trips ids and drops invalid entries, duplicates and overflow', () => {
    expect(decodeSettings(encodeSettings({ ...D, newsRead: ['a', 'b'] }), D).newsRead).toEqual(['a', 'b']);
    expect(dec({ newsRead: ['a', 3, null, '', 'a', 'x'.repeat(100), 'b'] }).newsRead).toEqual(['a', 'b']);
    expect(dec({ newsRead: 'a' }).newsRead).toEqual([]);
    const many = Array.from({ length: 400 }, (_, i) => `id${i}`);
    expect(dec({ newsRead: many }).newsRead).toEqual(many.slice(-200));
  });
});


describe("effects volume", () => {
  it("defaults to full (10) for old saves without the field and for invalid values", () => {
    expect(D.volume).toBe(10);
    for (const value of [undefined, null, "", "5", true, -1, 11, 4.5, NaN, Infinity]) {
      expect(dec({ volume: value }).volume).toBe(10);
    }
  });
  it("persists every integer from 0 (silent) through 10", () => {
    for (let value = 0; value <= 10; value++) {
      expect(decodeSettings(encodeSettings({ ...D, volume: value }), D).volume).toBe(value);
    }
  });
});


describe('device play history (#1104)', () => {
  it('migrates an old save to empty history regardless of its setup choice', () => {
    expect(dec({ mode: 'tournament' })).toMatchObject({
      lastPlayedMode: null,
      playCounts: { bot: 0, online: 0, '2p': 0, tournament: 0, bots: 0, event: 0 },
    });
  });
  it('loads a save from before the career counter with every count kept and career at 0 (#1839)', () => {
    const old = { playCounts: { bot: 9, online: 4, '2p': 1, tournament: 3, bots: 2, event: 5 }, lastPlayedMode: 'bot' };
    expect(dec(old)).toMatchObject({ lastPlayedMode: 'bot', playCounts: { bot: 9, online: 4, '2p': 1, tournament: 3, bots: 2, event: 5, career: 0 } });
    expect(dec({ playCounts: { ...old.playCounts, career: 6 }, lastPlayedMode: 'career' })).toMatchObject({ lastPlayedMode: 'career', playCounts: { bot: 9, career: 6 } });
  });
  it('validates each count and the last played mode independently', () => {
    expect(dec({ playCounts: { bot: 3, online: -1, '2p': 1.5, tournament: '4', bots: 2, event: 7, surprise: 99 }, lastPlayedMode: 'event' })).toMatchObject({
      lastPlayedMode: 'event', playCounts: { bot: 3, online: 0, '2p': 0, tournament: 0, bots: 2, event: 7 },
    });
    for (const playCounts of [null, [], 'bad', { bot: Number.MAX_SAFE_INTEGER + 1 }]) {
      expect(dec({ playCounts, lastPlayedMode: 'invalid' })).toMatchObject({ lastPlayedMode: null, playCounts: { bot: 0 } });
    }
  });
});

describe('control bindings (#838)', () => {
  const custom = (): Bindings => {
    const b = cloneBindings(DEFAULT_BINDINGS);
    b.wasd.jump = 'KeyJ'; b.wasd.jump2 = null; b.arrows.trigger = 'Slash'; b.pad.jump = 2; b.pad.trigger = 0;
    return b;
  };
  it('an old save without bindings loads today\'s keys (W jump, Space jump2)', () => {
    const b = dec({ level: 1 }).bindings;
    expect(b).toEqual(DEFAULT_BINDINGS);
    expect(b.wasd).toMatchObject({ jump: 'KeyW', jump2: 'Space' });
    expect(decodeSettings('not json', D).bindings).toEqual(DEFAULT_BINDINGS);
  });
  it('a valid custom table round-trips and never aliases the frozen defaults', () => {
    const b = decodeSettings(encodeSettings({ ...D, bindings: custom() }), D).bindings;
    expect(b).toEqual(custom());
    const plain = dec({}).bindings;
    expect(plain).not.toBe(DEFAULT_BINDINGS);
    expect(plain.wasd).not.toBe(DEFAULT_BINDINGS.wasd);
    expect(Object.isFrozen(plain.wasd)).toBe(false);
  });
  it('one bad action falls back to its own default, the rest is kept', () => {
    const raw = custom() as unknown as Record<string, Record<string, unknown>>;
    raw.wasd.left = 7; raw.arrows.jump = ''; raw.pad.aimUp = -1; raw.pad.right = 1.5; raw.arrows.left = null;
    const b = dec({ bindings: raw }).bindings;
    expect(b.wasd).toMatchObject({ left: 'KeyA', jump: 'KeyJ', jump2: null });
    expect(b.arrows).toMatchObject({ jump: 'ArrowUp', left: 'ArrowLeft', trigger: 'Slash' });
    expect(b.pad).toMatchObject({ aimUp: 12, right: 15, jump: 2, trigger: 0 });
  });
  it('a table with a collision loads the full defaults', () => {
    const raw = cloneBindings(DEFAULT_BINDINGS); raw.wasd.jump = 'KeyJ'; raw.arrows.left = 'KeyA';
    expect(dec({ bindings: raw }).bindings).toEqual(DEFAULT_BINDINGS);
  });
  it('a reserved key or button falls back to that action\'s default', () => {
    const raw = custom(); raw.wasd.trigger = 'Tab'; raw.pad.left = 9;
    const b = dec({ bindings: raw }).bindings;
    expect(b.wasd).toMatchObject({ trigger: 'KeyQ', jump: 'KeyJ' });
    expect(b.pad).toMatchObject({ left: 14, jump: 2 });
  });
  it('an overlong key code or a button outside the standard range 0..16 falls back to that action\'s default', () => {
    const raw = custom() as unknown as Record<string, Record<string, unknown>>;
    raw.wasd.trigger = 'K'.repeat(1000); raw.arrows.trigger = 'x'.repeat(33); raw.pad.left = 17; raw.pad.right = 99; raw.pad.aimUp = -1;
    const b = dec({ bindings: raw }).bindings;
    expect(b.wasd).toMatchObject({ trigger: 'KeyQ', jump: 'KeyJ' });
    expect(b.arrows).toMatchObject({ trigger: 'Period' });
    expect(b.pad).toMatchObject({ left: 14, right: 15, aimUp: 12, jump: 2 });
  });
  it('keeps a key code of exactly 32 chars', () => {
    const raw = custom(); raw.arrows.trigger = 'Q'.repeat(32);
    expect(dec({ bindings: raw }).bindings.arrows.trigger).toBe('Q'.repeat(32));
  });
  it.each([[null], ['x'], [[]], [3]])('a non-object bindings value %j loads the defaults', bindings => {
    expect(dec({ bindings }).bindings).toEqual(DEFAULT_BINDINGS);
  });
});

// #1815: the bot personality is no setting any more. A save from #1724 that still names a choice loads without error, the
// choice is dropped (every bot match draws at random) and the next write leaves it out.
describe('botPersonality from an old save', () => {
  it('is not a setting', () => {
    expect(D).not.toHaveProperty('botPersonality');
  });

  it('loads a saved choice without error and drops it on the next write', () => {
    for (const choice of ['random', 'classic', 'smasher', 'boss', 7]) {
      const got = dec({ level: 1, botPersonality: choice });
      expect(got, String(choice)).not.toHaveProperty('botPersonality');
      expect(got.level).toBe(1);
      expect(encodeSettings(got)).not.toContain('botPersonality');
    }
  });
});


it('drops a stored showOwnedInShop setting without losing current settings (#2296)', () => {
  const decoded = dec({ showOwnedInShop: true, purist: true });
  expect(decoded).not.toHaveProperty('showOwnedInShop');
  expect(decoded.purist).toBe(true);
  expect(JSON.parse(encodeSettings(decoded))).not.toHaveProperty('showOwnedInShop');
});
