import { expect, it, vi } from 'vitest';
import { replayFixture } from '../../support/replay-fixture';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayMatch } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';

const path = '../../../src/game/replay-player';
const module = await import(path).catch(() => ({})) as Partial<typeof import('../../../src/game/replay-player')>;
it('loads at tick zero, seeks through keyframes with exact RNG state, clamps and transports', async () => {
  const { log, doc } = replayFixture();
  const player = module.ReplayPlayer ? new module.ReplayPlayer() : undefined;
  await player?.load(doc);
  expect(player?.tick, 'a loaded replay starts at tick zero').toBe(0);
  const random = seededRng(117);
  for (const tick of [0, 299, 300, 301, 599, 600, doc.length, ...Array.from({ length: 20 }, () => Math.floor(random.next() * doc.length))]) {
    player!.seek(tick);
    expect(checksumMatch(player!.match)).toBe(checksumMatch(replayMatch(log, tick)));
  }
  player!.seek(-10); expect(player!.tick).toBe(0);
  player!.seek(doc.length + 999); expect(player!.tick).toBe(doc.length);
  player!.seek(900); player!.step(-300); expect(player!.tick).toBe(600);
  player!.step(300); expect(player!.tick).toBe(900);
  player!.play(); player!.advance(); expect(player!.tick).toBe(901);
  player!.pause(); player!.advance(); expect(player!.tick).toBe(901);
  player!.seek(doc.length - 1); player!.play(); player!.advance(); expect(player!.playing).toBe(false);
});
it('yields its load pass every 300 ticks and emits events only for playing ticks, never seek or load', async () => {
  const { doc } = replayFixture(3600), yieldFrame = vi.fn(async () => {});
  const player = module.ReplayPlayer ? new module.ReplayPlayer(yieldFrame) : undefined;
  const event = vi.fn();
  await player?.load(doc); expect(yieldFrame).toHaveBeenCalledTimes(12);
  player!.seek(1000); expect(event).not.toHaveBeenCalled();
  player!.seek(0); player!.play();
  for (let n = 0; n < doc.length; n++) player!.advance(event);
  expect(event).toHaveBeenCalled();
  expect(player!.marks).toEqual(doc.marks);
});
it('stops a pending load when the viewer closes, without starting playback later', async () => {
  const { doc } = replayFixture();
  let release: () => void = () => {};
  const player = new module.ReplayPlayer!(() => new Promise<void>(resolve => { release = resolve; }));
  const loading = player.load(doc);
  expect(player.tick).toBe(300);
  player.dispose?.(); release(); await Promise.resolve();
  expect(player.tick, 'closed load must not enter another chunk').toBe(300);
  await loading; player.play(); expect(player.playing).toBe(false);
});
