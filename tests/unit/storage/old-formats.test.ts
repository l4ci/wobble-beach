import { describe, expect, it } from 'vitest';
import { decodeProfiles, splitNestedProfiles } from '../../../src/storage/profile-codec';
import { decodeSettings, decodeTourPlayers, defaultSettings } from '../../../src/storage/settings-codec';
import { KvRepository } from '../../../src/storage/kv-repository';
import { SyncingRepository } from '../../../src/storage/syncing-repository';
import { fixture } from './fixtures';

/**
 * Characterisation of every old save format the current code reads: the decoded result and the bytes left in the
 * store must stay identical across refactors of the migration code.
 */
const newId = (): string => 'new';
const unversioned = { id: 'p', name: 'Player', color: 'Blau', ball: 3, inventory: ['bumps', 'cap'] };
const v1 = { ...unversioned, ballEquipmentVersion: 1, ball: 'ball:swirl', inventory: ['bumps', 'ball:logo', 'cap', 'ball:white', 'ball:swirl'] };
const v2 = JSON.parse(JSON.stringify(decodeProfiles(JSON.stringify([v1]), 'p', newId).profiles[0]));

function store(initial: Record<string, string>) {
  const values = new Map(Object.entries(initial));
  const writes: string[] = [];
  const kv = { get: (k: string) => values.get(k) ?? null, set: (k: string, v: string) => { writes.push(k); values.set(k, v); }, remove: (k: string) => { values.delete(k); } };
  return { values, writes, kv, dump: () => Object.fromEntries([...values].sort(([a], [b]) => a.localeCompare(b))) };
}
const noTransport = { pull: async () => ({ docs: [], cursor: 0 }), push: async () => ({ accepted: [], rejected: [], invalid: [] }) };

describe('old save formats', () => {
  it('decodes the nested profile fixtures', () => {
    expect(JSON.stringify(splitNestedProfiles(fixture('profiles-two.json'), null, newId))).toMatchInlineSnapshot(`"{"profiles":[{"id":"prof0001","name":"Volker","color":"Blau","device":"auto","ball":"ball:beach","ballEquipmentVersion":2,"country":"DE","skin":{"id":"bumps","parts":[]},"inventory":["bumps","ball:logo","color:Rot","color:Blau","color:Grün","color:Gelb","color:Orange","ball:beach"]},{"id":"prof0002","name":"Zweite","color":"Pink","device":"wasd","ball":"ball:logo","ballEquipmentVersion":2,"country":"AT","skin":{"id":"bumps","parts":[]},"inventory":["bumps","ball:logo","color:Rot","color:Blau","color:Grün","color:Gelb","color:Orange","color:Pink"]}],"stats":{"prof0001":{"games":0,"wins":0,"losses":0,"points":0,"pointsAgainst":0,"touches":0,"smashes":0,"faults":0,"longestRally":0,"botWins":[0,0,0],"tournaments":0,"tournamentWins":0,"seconds":0,"botWatchSeconds":0,"bestStreak":0,"streak":0,"shutouts":0,"comebacks":0,"turboWins":0,"bo3Wins":0,"cleanWins":0,"maxSmashGame":0,"secret":{},"gold":0,"xp":0},"prof0002":{"games":5,"wins":0,"losses":0,"points":0,"pointsAgainst":0,"touches":0,"smashes":0,"faults":0,"longestRally":0,"botWins":[0,0,0],"tournaments":0,"tournamentWins":0,"seconds":0,"botWatchSeconds":0,"bestStreak":0,"streak":0,"shutouts":0,"comebacks":0,"turboWins":0,"bo3Wins":0,"cleanWins":0,"maxSmashGame":0,"secret":{},"gold":0,"xp":0}}}"`);
    expect(JSON.stringify(splitNestedProfiles(null, fixture('legacy-single-profile.json'), newId))).toMatchInlineSnapshot(`"{"profiles":[{"id":"new","name":"Alt","color":"Blau","device":"auto","ball":"ball:swirl","ballEquipmentVersion":2,"country":"DE","skin":{"id":"bumps","parts":[]},"inventory":["bumps","ball:logo","color:Rot","color:Blau","color:Grün","color:Gelb","color:Orange","ball:swirl"]}],"stats":{"new":{"games":3,"wins":2,"losses":0,"points":0,"pointsAgainst":0,"touches":0,"smashes":0,"faults":0,"longestRally":0,"botWins":[0,0,0],"tournaments":0,"tournamentWins":0,"seconds":0,"botWatchSeconds":0,"bestStreak":0,"streak":0,"shutouts":0,"comebacks":0,"turboWins":0,"bo3Wins":0,"cleanWins":0,"maxSmashGame":0,"secret":{},"gold":0,"xp":0}}}"`);
  });
  it('decodes identity lists of every supported version and refuses a future one', () => {
    for (const p of [unversioned, v1, v2]) expect(JSON.stringify(decodeProfiles(JSON.stringify([p]), 'p', newId))).toMatchSnapshot();
    expect(decodeProfiles(JSON.stringify([{ ...v2, ballEquipmentVersion: 3 }]), 'p', newId)).toEqual({ profiles: [], activeId: null });
  });
  it('decodes the settings fixtures and a settings document without volume', () => {
    const d = defaultSettings();
    expect(JSON.stringify(decodeSettings(fixture('settings-current.json'), d))).toMatchInlineSnapshot(`"{"inputPreferences":{"version":0,"choices":{},"recovery":{},"deleted":[]},"level":1,"setsMode":1,"turbo":false,"devs":["auto","arrows"],"playerColor":"Orange","botColorChoice":"Blau","muted":true,"volume":7,"ambienceVolume":10,"uiVolume":10,"musicVolume":10,"pointSound":"bell","vibration":false,"touchJump":"button","touchFixed":true,"touchAutoHide":false,"tiltSensitivity":5,"purist":false,"lang":"en","fx":{"gimmicks":false,"clouds":false,"sun":false,"sea":false,"shadows":false,"particles":false,"fps":false,"screenShake":true},"mode":"bot","playCounts":{"bot":0,"online":0,"2p":0,"tournament":0,"bots":0,"event":0,"career":0},"lastPlayedMode":null,"playerNames":["Volker","Gast"],"tourFormat":"single","coopProf":["__active",null],"custom":{"on":false,"speed":1,"sets":1,"points":15,"deuce":true,"gravity":1,"ball":1,"touches":3,"net":1,"bounce":1,"blob":1,"golden":false,"time":0,"catchup":false,"speedup":false,"jump":1,"arena":0,"daytime":0},"accountNudgeLastShown":0,"newsRead":[],"bindings":{"wasd":{"left":"KeyA","right":"KeyD","jump":"KeyW","jump2":"Space","trigger":"KeyQ","aimUp":"KeyW","aimDown":"KeyS","aimLeft":"KeyA","aimRight":"KeyD"},"arrows":{"left":"ArrowLeft","right":"ArrowRight","jump":"ArrowUp","jump2":null,"trigger":"Period","aimUp":"ArrowUp","aimDown":"ArrowDown","aimLeft":"ArrowLeft","aimRight":"ArrowRight"},"pad":{"left":14,"right":15,"jump":0,"jump2":null,"trigger":3,"aimUp":12,"aimDown":13,"aimLeft":14,"aimRight":15}}}"`);
    expect(JSON.stringify(decodeSettings(fixture('settings-v1-coopUseProfile-false.json'), d))).toMatchInlineSnapshot(`"{"inputPreferences":{"version":0,"choices":{},"recovery":{},"deleted":[]},"level":2,"setsMode":3,"turbo":true,"devs":["wasd","arrows"],"playerColor":"Pink","botColorChoice":"random","muted":false,"volume":10,"ambienceVolume":10,"uiVolume":10,"musicVolume":10,"pointSound":"whistle","vibration":true,"touchJump":"button","touchFixed":true,"touchAutoHide":false,"tiltSensitivity":5,"purist":false,"lang":null,"fx":{"gimmicks":true,"clouds":true,"sun":true,"sea":true,"shadows":true,"particles":true,"fps":false,"screenShake":true},"mode":"2p","playCounts":{"bot":0,"online":0,"2p":0,"tournament":0,"bots":0,"event":0,"career":0},"lastPlayedMode":null,"playerNames":["Anna","Ben"],"tourFormat":"double","coopProf":["__active",null],"custom":{"on":false,"speed":1,"sets":1,"points":15,"deuce":true,"gravity":1,"ball":1,"touches":3,"net":1,"bounce":1,"blob":1,"golden":false,"time":0,"catchup":false,"speedup":false,"jump":1,"arena":0,"daytime":0},"accountNudgeLastShown":0,"newsRead":[],"bindings":{"wasd":{"left":"KeyA","right":"KeyD","jump":"KeyW","jump2":"Space","trigger":"KeyQ","aimUp":"KeyW","aimDown":"KeyS","aimLeft":"KeyA","aimRight":"KeyD"},"arrows":{"left":"ArrowLeft","right":"ArrowRight","jump":"ArrowUp","jump2":null,"trigger":"Period","aimUp":"ArrowUp","aimDown":"ArrowDown","aimLeft":"ArrowLeft","aimRight":"ArrowRight"},"pad":{"left":14,"right":15,"jump":0,"jump2":null,"trigger":3,"aimUp":12,"aimDown":13,"aimLeft":14,"aimRight":15}}}"`);
    expect(decodeSettings(fixture('settings-v1-coopUseProfile-false.json'), d).volume).toBe(d.volume);
    expect(decodeSettings(null, d)).toEqual(d);
  });
  it('decodes the old tour player seeds', () => {
    expect(JSON.stringify(decodeTourPlayers(fixture('tourPlayers-old-profile-flag.json')))).toMatchInlineSnapshot(`"[{"name":"Anna","color":"Orange","device":"wasd","profileId":"__active"},{"name":"Ben","color":"Blau","device":"arrows","profileId":null}]"`);
  });
  it('migrates the nested profile store once and leaves the sources untouched', async () => {
    const s = store({ 'bv.profiles': fixture('profiles-two.json'), 'bv.activeProfile': 'prof0002' });
    const repo = new KvRepository(s.kv, newId);
    expect(JSON.stringify(await repo.loadProfiles())).toMatchSnapshot();
    const after = s.dump();
    expect(after).toMatchSnapshot();
    await repo.loadProfiles();
    expect(s.dump()).toEqual(after);
  });
  it('migrates the single legacy profile', async () => {
    const s = store({ 'bv.profile': fixture('legacy-single-profile.json') });
    expect(JSON.stringify(await new KvRepository(s.kv, newId).loadProfiles())).toMatchSnapshot();
    expect(s.dump()).toMatchSnapshot();
  });
  it('does not migrate a future nested profile', async () => {
    const raw = JSON.stringify([{ ...v2, ballEquipmentVersion: 3 }]);
    const s = store({ 'bv.profiles': raw });
    expect(await new KvRepository(s.kv, newId).loadProfiles()).toEqual({ profiles: [], activeId: null });
    expect(s.dump()).toEqual({ 'bv.profiles': raw });
  });
  it.each([['unversioned', unversioned], ['version 1', v1], ['version 2', v2], ['future', { ...v2, ballEquipmentVersion: 3 }]])(
    'SyncingRepository loads a %s stored profile and rewrites it only when it is an upgrade source', async (version, p) => {
      const s = store({ 'bv.identities': JSON.stringify([p]), 'bv.sync': JSON.stringify({ seeded: true, cursor: 4, keys: [], stamps: {} }) });
      const repo = new SyncingRepository(new KvRepository(s.kv, newId), s.kv, noTransport, { clock: () => 20, schedule: () => {} });
      const loaded = await repo.loadProfiles();
      expect(JSON.stringify(loaded)).toMatchSnapshot();
      expect(s.dump()).toMatchSnapshot();
      const after = s.dump();
      const writes = s.writes.length;
      expect(s.writes.filter(key => key === 'bv.identities')).toHaveLength(version === 'unversioned' || version === 'version 1' ? 1 : 0);
      expect(await repo.loadProfiles()).toEqual(loaded);
      const rebooted = new SyncingRepository(new KvRepository(s.kv, newId), s.kv, noTransport, { clock: () => 30, schedule: () => {} });
      expect(await rebooted.loadProfiles()).toEqual(loaded);
      expect(s.dump()).toEqual(after);
      expect(s.writes).toHaveLength(writes);
    });
});
