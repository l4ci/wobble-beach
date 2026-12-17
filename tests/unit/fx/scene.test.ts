import { describe, expect, it } from 'vitest';
import { NET_TOP, NET_X } from '../../../src/config/constants';
import type { Gimmick } from '../../../src/fx/gimmicks';
import { sceneHits, type SceneEnv } from '../../../src/fx/scene';

const env = (over: Partial<SceneEnv> = {}): SceneEnv => ({
  sunOn: true, viewY0: 0, phase: 'play', ball: { x: 200, y: 300 }, ballR: 24, gimmicks: [], ...over,
});
const gim = (g: { type: 'turtle'; x: number; y: number } | { type: 'fish'; x: number; y: number }): Gimmick =>
  g.type === 'turtle' ? { dir: 1, t: 0, done: false, v: 0, ...g } : { dir: 1, t: 0, done: false, ...g };

/** The effect target of a click. */
const effectAt = (wx: number, wy: number, e: SceneEnv) => sceneHits(wx, wy, e).effect;

describe('sceneHits effect', () => {
  it('finds the sun at its center', () => {
    expect(effectAt(660, 110, env())?.target).toBe('sun');
  });
  it('ignores the sun when the flag is off', () => {
    expect(effectAt(660, 110, env({ sunOn: false }))).toBeNull();
  });
  it('returns null far from everything', () => {
    expect(effectAt(5, 5, env())).toBeNull();
  });
  it('finds the net post', () => {
    expect(effectAt(NET_X, NET_TOP + 20, env())?.target).toBe('post');
  });
  it('prefers the dead ball over a turtle underneath it', () => {
    const turtle = gim({ type: 'turtle', x: 200, y: 300 });
    const hit = effectAt(200, 300, env({ phase: 'point', gimmicks: [turtle] }));
    expect(hit?.target).toBe('ball');
    expect(effectAt(200, 300, env({ gimmicks: [turtle] }))).toEqual({ target: 'turtle', ref: turtle });
  });
  it('finds a fish by its raised hit circle', () => {
    const fish = gim({ type: 'fish', x: 100, y: 462 });
    expect(effectAt(100, 432, env({ gimmicks: [fish] }))?.target).toBe('fish');
  });
});
