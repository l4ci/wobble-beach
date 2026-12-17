import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { coreDebugMembers, createDebugApi } from '../../../src/app/debug-hook';
import { createDebugSession } from '../../../src/app/debug-session';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';

const session = () => createAppState({ createFxState, rng: seededRng(1) }).session;

describe('debug.install', () => {
  it('does nothing without wbdebug=1', () => {
    const t = {} as Window;
    createDebugSession('?x=1').install(createDebugApi(session()), t);
    expect(t.__wbDebug).toBeUndefined();
  });
  it('installs the real api with wbdebug=1', () => {
    const t = {} as Window, S = session();
    createDebugSession('?wbdebug=1').install(createDebugApi(S), t);
    t.__wbDebug!.setFaces(['smash', 'lost']);
    expect(S.faces.map(f => [f.kind, f.framesLeft])).toEqual([['smash', -1], ['lost', -1]]);
    t.__wbDebug!.setSkins([{ id: 'plain', parts: [] }, { id: 'bumps', parts: ['cap'] }]);
    expect(S.skins).toEqual([{ id: 'plain', parts: [] }, { id: 'bumps', parts: ['cap'] }]);
  });
  it('names the live session; the attached hook carries named core members, never the core', async () => {
    const t = {} as Window, S = session(), debug = createDebugSession('?wbdebug=1');
    const saved: string[] = [], recorded: number[] = [], questCalls: string[] = [];
    const repo = (name: string) => ({ saveStats: async (id: string) => { saved.push(`${name}:${id}`); return { ok: true } as const; } });
    const core = {
      host: { repo: repo('guest') },
      profiles: { recordProfileGame: (winIdx: number) => { recorded.push(winIdx); } },
      quests: { replaceQuests: () => { questCalls.push('replace'); }, activateQuest: async (id: string) => { questCalls.push(`activate:${id}`); }, claimQuest: async (id: string, instanceId: string) => { questCalls.push(`claim:${id}:${instanceId}`); return 5; } },
    };
    debug.install(createDebugApi(S), t);
    debug.attach(coreDebugMembers(core));
    const api = t.__wbDebug!;
    expect(api.session()).toBe(S);
    expect(api).not.toHaveProperty('core');
    // Members read the core on each call: a repository swapped after install is the one that saves.
    core.host.repo = repo('account');
    await api.saveStats!('p1', S.stats.p1!);
    api.recordProfileGame!(1, S.match.stats);
    api.quests!.replace();
    await api.quests!.activate('p1', false);
    expect(await api.quests!.claim('p1', 'q1')).toBe(5);
    expect({ saved, recorded, questCalls }).toEqual({ saved: ['account:p1'], recorded: [1], questCalls: ['replace', 'activate:p1', 'claim:p1:q1'] });
  });
});


describe('decorative fixtures', () => {
  it('forwards explicit seasonal pins, including an empty-season pin', () => {
    const pins: unknown[] = [];
    const api = createDebugApi(session(), undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      season => pins.push(season));
    expect(api).toHaveProperty('pinSeason');
    api.pinSeason('halloween'); api.pinSeason(null);
    expect(pins).toEqual(['halloween', null]);
  });
  it('exposes copied scenery state without changing match or profile data', () => {
    const S = session(), api = createDebugApi(S);
    const before = JSON.stringify({ match: S.match, profile: S.profile });
    expect(api).toHaveProperty('gimmicks');
    api.setGimmicks([{ type: 'castle', x: 180, y: 575, dir: 1, t: 0, done: false, fall: 0 }]);
    const copy = api.gimmicks(); copy[0].x = 900;
    expect(api.gimmicks()[0].x).toBe(180);
    expect(JSON.stringify({ match: S.match, profile: S.profile })).toBe(before);
  });
});
