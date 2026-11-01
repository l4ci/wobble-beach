import { describe, expect, it } from 'vitest';
import { clearFace, resetFaces, setFace, tickFaces, type FaceState } from '../../../src/game/faces';

const mk = (): [FaceState, FaceState] => [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }];

describe('faces', () => {
  it('smash overrides jump, jump does not override smash', () => {
    const f = mk();
    setFace(f, 0, 'jump', -1); setFace(f, 0, 'smash', 20);
    expect(f[0]).toEqual({ kind: 'smash', framesLeft: 20 });
    setFace(f, 0, 'jump', -1);
    expect(f[0].kind).toBe('smash');
  });
  it('lost overrides smash, cheer overrides lost', () => {
    const f = mk();
    setFace(f, 1, 'smash', 20); setFace(f, 1, 'lost', -1);
    expect(f[1].kind).toBe('lost');
    setFace(f, 1, 'cheer', -1);
    expect(f[1].kind).toBe('cheer');
  });
  it('equal priority refreshes', () => {
    const f = mk();
    setFace(f, 0, 'smash', 5); setFace(f, 0, 'smash', 20);
    expect(f[0].framesLeft).toBe(20);
  });
  it('tick: 20 frames then neutral, exactly after 20 calls', () => {
    const f = mk();
    setFace(f, 0, 'smash', 20);
    for (let i = 0; i < 19; i++) tickFaces(f);
    expect(f[0].kind).toBe('smash');
    tickFaces(f);
    expect(f[0]).toEqual({ kind: 'neutral', framesLeft: 0 });
  });
  it('-1 never ticks', () => {
    const f = mk();
    setFace(f, 0, 'cheer', -1);
    for (let i = 0; i < 100; i++) tickFaces(f);
    expect(f[0]).toEqual({ kind: 'cheer', framesLeft: -1 });
  });
  it('clearFace only clears the matching kind', () => {
    const f = mk();
    setFace(f, 0, 'smash', 20);
    clearFace(f, 0, 'jump');
    expect(f[0].kind).toBe('smash');
    setFace(f, 1, 'jump', -1);
    clearFace(f, 1, 'jump');
    expect(f[1]).toEqual({ kind: 'neutral', framesLeft: 0 });
  });
  it('resetFaces sets both neutral', () => {
    const f = mk();
    setFace(f, 0, 'cheer', -1); setFace(f, 1, 'lost', -1);
    resetFaces(f);
    expect(f).toEqual(mk());
  });
});
