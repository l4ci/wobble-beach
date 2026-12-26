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
