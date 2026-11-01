import { describe, expect, it } from 'vitest';
import { installDebugHook } from '../../../src/app/debug-hook';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';

const api = (S: ReturnType<typeof createAppState>['session']) => ({
  setFaces(k: ['smash' | 'lost' | 'cheer' | 'jump' | 'neutral', 'smash' | 'lost' | 'cheer' | 'jump' | 'neutral']) { for (let i = 0; i < 2; i++) S.faces[i].kind = k[i], S.faces[i].framesLeft = -1; },
  setSkins(r: [{ id: string; parts: string[] }, { id: string; parts: string[] }]) { S.skins[0] = r[0]; S.skins[1] = r[1]; },
});

describe('installDebugHook', () => {
  it('does nothing without wbdebug=1', () => {
    const t = {} as Window; const S = createAppState({ rng: seededRng(1), ballStyleCount: 3 }).session;
    installDebugHook('?x=1', api(S), t);
    expect((t as unknown as Record<string, unknown>).__wbDebug).toBeUndefined();
  });
  it('installs the api with wbdebug=1', () => {
    const t = {} as Window; const S = createAppState({ rng: seededRng(1), ballStyleCount: 3 }).session;
    installDebugHook('?wbdebug=1', api(S), t);
    t.__wbDebug!.setFaces(['smash', 'lost']);
    expect(S.faces.map(f => [f.kind, f.framesLeft])).toEqual([['smash', -1], ['lost', -1]]);
    t.__wbDebug!.setSkins([{ id: 'plain', parts: [] }, { id: 'bumps', parts: ['cap'] }]);
    expect(S.skins[1].parts).toEqual(['cap']);
  });
});
