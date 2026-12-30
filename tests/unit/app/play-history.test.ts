import { describe, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { selectPlaytest } from '../../../src/game/playtest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { KvRepository } from '../../../src/storage/kv-repository';
import { defaultSettings } from '../../../src/storage/settings-codec';
import { persistStartedPlay, recordStartedPlay } from '../../../src/app/play-history';

const fresh = () => createAppState({ createFxState, rng: seededRng(1) }).session;
describe('recording actual play starts', () => {
  it('moves the first match of a new player from due to playing, and ends it at the next start (#2160)', () => {
    const session = fresh(), save = vi.fn();
    session.mode = 'bot';
    recordStartedPlay(session, save);
    expect(session.firstMatch).toBeNull();   // no onboarding in this page session
    session.firstMatch = 'due';
    recordStartedPlay(session, save);
    expect(session.firstMatch).toBe('playing');
    recordStartedPlay(session, save);
    expect(session.firstMatch).toBeNull();
  });
  it('records every local mode and saves device settings once per start', () => {
    const session = fresh(), save = vi.fn();
    for (const mode of ['bot', '2p', 'bots', 'tournament'] as const) { session.mode = mode; recordStartedPlay(session, save); }
    expect(session.playCounts).toMatchObject({ bot: 1, '2p': 1, bots: 1, tournament: 1, event: 0, online: 0 });
    expect(session.lastPlayedMode).toBe('tournament');
    expect(save).toHaveBeenCalledTimes(4);
  });
  it('distinguishes ordinary online and both ways of playing the weekly event', () => {
    const session = fresh(), save = vi.fn(), event = weeklyEventAt(1767571200000);
    session.mode = 'bot'; session.matchVariant = { kind: 'event', event, level: 1 };
    recordStartedPlay(session, save);
    session.mode = 'online'; session.matchVariant = null; session.online.playlist = event;
    recordStartedPlay(session, save);
    session.online.playlist = null;
    recordStartedPlay(session, save);
    expect(session.playCounts).toMatchObject({ bot: 0, online: 1, event: 2 });
    expect(session.lastPlayedMode).toBe('online');
    expect(save).toHaveBeenCalledTimes(3);
  });
  it('leaves a playtest out but for its tile, and the first match of a new player still starts with it (#2982)', () => {
    const session = fresh(), save = vi.fn(), before = { ...session.playCounts };
    session.firstMatch = 'due'; selectPlaytest(session, 1);
    recordStartedPlay(session, save);
    expect([session.playCounts, session.lastPlayedMode]).toEqual([before, null]);
    expect(save).toHaveBeenCalledExactlyOnceWith(null, 'pt-bot');   // the PLAY panel opens on it again (#3084)
    expect(session.firstMatch).toBe('playing');
  });
  it('records a career match as career, not vs Bot (#1839)', () => {
    const session = fresh(), save = vi.fn();
    session.mode = 'bot'; session.matchVariant = { kind: 'career', opponent: 'sunny' };
    recordStartedPlay(session, save);
    session.matchVariant = null;
    recordStartedPlay(session, save);
    session.matchVariant = { kind: 'career', opponent: 'sunny' };
    recordStartedPlay(session, save);
    expect(session.playCounts).toMatchObject({ bot: 1, career: 2, event: 0 });
    expect(session.lastPlayedMode).toBe('career');
    expect(save.mock.calls).toEqual([['career', 'career'], ['bot', 'bot'], ['career', 'career']]);
  });
});


it('persists only history, preserving preferences and tournament players across concurrent starts', async () => {
  const data = new Map<string, string>();
  let queue = Promise.resolve();
  const repo = new KvRepository({ get: key => data.get(key) ?? null, set: (key, value) => { data.set(key, value); }, remove: key => { data.delete(key); } }, () => 'id', run => {
    const result = queue.then(run);
    queue = result.then(() => {}, () => {});
    return result;
  });
  const settings = { ...defaultSettings(), mode: 'tournament' as const, level: 2, playerColor: 'Rot' as const };
  const players = [{ name: 'Saved', color: 'Blau' as const, device: 'arrows' as const, profileId: null }];
  await repo.saveSettings(settings, players);
  await Promise.all([persistStartedPlay(repo, 'online', 'ranked'), persistStartedPlay(repo, 'online', 'ranked'), persistStartedPlay(repo, 'event', null)]);
  expect(await repo.loadSettings()).toEqual({ ...settings, playCounts: { ...settings.playCounts, online: 2, event: 1 }, lastPlayedMode: 'event', lastPlayTile: 'ranked' });
  expect(await repo.loadTourPlayers()).toEqual(players);
});
