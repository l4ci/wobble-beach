import type { Decor } from './draw';

/** Copy optional fields too: a new HUD effect must not inherit the old one's name or announcement. */
function copyInto<T extends object>(target: T, source: T): void {
  for (const key in target) if (!Object.hasOwn(source, key)) delete target[key];
  Object.assign(target, source);
}

/** Reusable, draw-only numeric view of one tick. The returned view is borrowed until the next sample. */
export function createTickBlend<T extends object>(keys: readonly (keyof T)[], continuous: (a: T, b: T) => boolean = () => true) {
  let previous: T | null = null, drawn: T | null = null;
  return {
    capture(current: T): void {
      if (!previous) { previous = { ...current }; drawn = { ...current }; }
      else copyInto(previous, current);
    },
    view(current: T, alpha: number): T {
      if (!previous || !drawn || alpha >= 1 || !continuous(previous, current)) return current;
      copyInto(drawn, current);
      const a = Math.max(0, alpha);
      for (const key of keys) {
        const from = previous[key], to = current[key];
        if (typeof from === 'number' && typeof to === 'number' && Number.isFinite(from) && Number.isFinite(to)) {
          drawn[key] = (from + (to - from) * a) as T[keyof T];
        }
      }
      return drawn;
    },
  };
}

/** Identity, rather than array index, follows survivors through in-place compaction. New items draw at their spawn. */
function createListBlend<T extends object>(keys: readonly (keyof T)[], continuous: (a: T, b: T) => boolean = () => true) {
  const records = new WeakMap<T, { tick: number; blend: ReturnType<typeof createTickBlend<T>> }>();
  const drawn: T[] = [];
  let tick = 0;
  return {
    capture(items: readonly T[]): void {
      tick++;
      for (const item of items) {
        let record = records.get(item);
        if (!record) { record = { tick, blend: createTickBlend<T>(keys, continuous) }; records.set(item, record); }
        record.tick = tick;
        record.blend.capture(item);
      }
    },
    view(items: T[], alpha: number): T[] {
      if (alpha >= 1 || tick === 0) return items;
      for (let i = 0; i < items.length; i++) {
        const item = items[i], record = records.get(item);
        drawn[i] = record?.tick === tick ? record.blend.view(item, alpha) : item;
      }
      drawn.length = items.length;
      return drawn;
    },
  };
}

/** Previous decor is captured before its tick, including pre-gravity velocities and collision positions.
 * Only newborn/surviving items are drawn; snapshots never resurrect expired pieces. All sample buffers are reused.
 */
export function createDecorInterpolator(source: Decor) {
  const particles = createListBlend<Decor['particles'][number]>(['x', 'y', 'life']);
  const confetti = createListBlend<Decor['confetti'][number]>(['x', 'y', 'rot', 'life']);
  const puffs = createListBlend<Decor['puffs'][number]>(['t']);
  const ripples = createListBlend<Decor['ripples'][number]>(['t']);
  const actors = createListBlend<Decor['actors'][number]>(['t']);
  /** A new turn, a new tap or a new match starts at its own value; blending from the old one would show a pose of neither. */
  const extra = createTickBlend<NonNullable<Decor['extra']>>(['turn', 'tap', 'step', 'opened', 'ballX', 'smash', 'call', 'tint'],
    (a, b) => a.match === b.match && a.turns === b.turns && (['turn', 'tap', 'smash', 'call', 'tint'] as const).every(k => b[k] >= a[k] && a[k] < 0 === b[k] < 0));
  const clouds = createListBlend<Decor['clouds'][number]>(['x', 'wob'], (a, b) => a.img === b.img && Math.abs(a.x - b.x) < 100);
  const drawn: Decor = { ...source, flagFlapT: [0, 0] };
  let flag0 = 0, flag1 = 0, sun = 0, captured = false;
  return {
    capture(): void {
      particles.capture(source.particles); confetti.capture(source.confetti);
      puffs.capture(source.puffs); ripples.capture(source.ripples); clouds.capture(source.clouds); actors.capture(source.actors); if (source.extra) extra.capture(source.extra);
      flag0 = source.flagFlapT[0]; flag1 = source.flagFlapT[1]; sun = source.sunFlash; captured = true;
    },
    view(alpha: number): Decor {
      if (!captured || alpha >= 1) return source;
      drawn.particles = particles.view(source.particles, alpha); drawn.confetti = confetti.view(source.confetti, alpha);
      drawn.puffs = puffs.view(source.puffs, alpha); drawn.ripples = ripples.view(source.ripples, alpha);
      drawn.clouds = clouds.view(source.clouds, alpha); drawn.actors = actors.view(source.actors, alpha);
      drawn.extra = source.extra && extra.view(source.extra, alpha);
      const a = Math.max(0, alpha);
      drawn.flagFlapT[0] = flag0 + (source.flagFlapT[0] - flag0) * a;
      drawn.flagFlapT[1] = flag1 + (source.flagFlapT[1] - flag1) * a;
      drawn.sunFlash = sun + (source.sunFlash - sun) * a;
      drawn.shells = source.shells;
      return drawn;
    },
  };
}
