import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArenaActorId } from '../../../src/config/arena-actors';
import type { Arena } from '../../../src/config/arenas';
import { createIllustration } from '../../../src/render/arenas/illustration';
import { recordingCanvas } from '../fx/recording-canvas';
import { paintedBounds } from './painted-bounds';

const FX = { gimmicks: true, clouds: true, sun: true, sea: true, shadows: false, particles: false, fps: false, screenShake: true };
beforeEach(() => {
  vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} });
  vi.stubGlobal('document', { createElement: () => recordingCanvas({ width: 1000, height: 600 }).canvas });
});
afterEach(() => vi.unstubAllGlobals());

function stage(arena: Arena) {
  const target = recordingCanvas({ width: 1000, height: 600 });
  const art = createIllustration(target.ctx, arena, 'noon', FX);
  /** The calls of the foreground at `seconds`, with the actors given. */
  const front = (seconds: number, actors: { id: ArenaActorId; t: number }[] = []) => {
    art.paintBack(seconds, false, 0);
    const from = target.raw.length;
    art.paintFront(0, 600, actors);
    return target.raw.slice(from);
  };
  return { art, front };
}

describe('moon rover', () => {
  it('2942 is smaller than the small dome of the station and stands on the ground', () => {
    const { front } = stage('moon');
    const still = front(1).length, rover = paintedBounds(front(1, [{ id: 'rover', t: 400 }]).slice(still));
    expect(rover.right - rover.left).toBeLessThan(51);   // the small dome beside the dish is 102 wide
    expect(rover.right - rover.left).toBeGreaterThan(30);
    expect(rover.bottom).toBeGreaterThan(556);
    expect(rover.bottom).toBeLessThan(561);
  });
});

describe('crowd wave of a tap', () => {
  const FANS = 40;   // a wave paints far more ovals than the ring, the bear and the camera flashes of a tap
  const ovals = (calls: readonly (readonly unknown[])[]) => calls.filter(c => c[0] === 'ellipse').length;

  it('2942 starts once, then a tap gets its ring but no further wave until the break is over', () => {
    const { art, front } = stage('stadium');
    front(1);
    expect(art.tap(500, 420, false)).toBe('cheer');
    expect(ovals(front(1.8))).toBeGreaterThan(FANS);
    for (const at of [3, 8, 20, 40, 60]) {
      front(at);
      expect(art.tap(500, 330, false), 'the tap is answered').toBe('cheer');
      expect(ovals(front(at + 0.3)), `tap at ${at} s`).toBeGreaterThan(0);
      expect(ovals(front(at + 0.8)), `tap at ${at} s`).toBeLessThan(FANS);
    }
    front(62);
    art.tap(500, 330, false);
    expect(ovals(front(62.8))).toBeGreaterThan(FANS);
  });

  it('2942 does not follow a wave of the scenery plan', () => {
    const { art, front } = stage('stadium');
    front(1, [{ id: 'wave', t: 200 }]);
    art.tap(500, 330, false);
    expect(ovals(front(1.8))).toBeLessThan(FANS);
  });
});
