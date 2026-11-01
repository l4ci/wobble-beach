import { describe, expect, it } from 'vitest';
import { createDebugApi, installDebugHook } from '../../../src/app/debug-hook';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';

const session = () => createAppState({ rng: seededRng(1), ballStyleCount: 3 }).session;

describe('installDebugHook', () => {
  it('does nothing without wbdebug=1', () => {
    const t = {} as Window;
    installDebugHook('?x=1', createDebugApi(session()), t);
    expect(t.__wbDebug).toBeUndefined();
  });
  it('installs the real api with wbdebug=1', () => {
    const t = {} as Window, S = session();
    installDebugHook('?wbdebug=1', createDebugApi(S), t);
    t.__wbDebug!.setFaces(['smash', 'lost']);
    expect(S.faces.map(f => [f.kind, f.framesLeft])).toEqual([['smash', -1], ['lost', -1]]);
    t.__wbDebug!.setSkins([{ id: 'plain', parts: [] }, { id: 'bumps', parts: ['cap'] }]);
    expect(S.skins).toEqual([{ id: 'plain', parts: [] }, { id: 'bumps', parts: ['cap'] }]);
  });
});
