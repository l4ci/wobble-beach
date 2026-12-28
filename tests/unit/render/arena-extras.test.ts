import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARENA_EXTRAS, extraAtRest, type ArenaExtra } from '../../../src/config/arena-extras';
import type { Arena } from '../../../src/config/arenas';
import { createFxState } from '../../../src/fx/state';
import { createDecorInterpolator } from '../../../src/render/interpolate-decor';
import { createIllustration } from '../../../src/render/arenas/illustration';
import { recordingCanvas } from '../fx/recording-canvas';

const FX = { gimmicks: true, clouds: true, sun: true, sea: true, shadows: false, particles: false, fps: false, screenShake: true };
beforeEach(() => {
  vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} });
  vi.stubGlobal('document', { createElement: () => recordingCanvas({ width: 1000, height: 600 }).canvas });
});
afterEach(() => vi.unstubAllGlobals());

const PHONE = { scale: 1.298, css: 0.65 }, UPRIGHT = { scale: 0.8, css: 0.4875 };
const state = (id: ArenaExtra['id'], more: Partial<ArenaExtra> = {}): ArenaExtra => ({ ...extraAtRest(id), ...more });
function stage(arena: Arena, { gimmicks = true, scale = PHONE.scale } = {}) {
  const target = recordingCanvas({ width: 1000, height: 600 });
  const art = createIllustration(target.ctx, arena, 'noon', { ...FX, gimmicks }, 1000, scale);
  /** What the foreground paints for the figure, `seconds` into the match. */
  const front = (extra: ArenaExtra | null, seconds = 1, reduced = false) => {
    art.paintBack(seconds, reduced, 0);
    const from = target.raw.length;
    art.paintFront(600, [], extra);
    return JSON.stringify(target.raw.slice(from).map(call => call.map(v => (typeof v === 'object' ? 'object' : v))));   // a canvas argument is not what differs
  };
  return { art, front };
}

describe('tap spots', () => {
  it('finds the figure before the older target under it', () => {
    for (const [arena, x, y] of [['city', 28, 127], ['moon', 59, 416], ['snow', 833, 372], ['jungle', 107, 235], ['cove', 133, 382]] as const) {
      const { art, front } = stage(arena);
      front(null);
      expect(art.tapExtra(x, y, PHONE.css)).toEqual({ id: ARENA_EXTRAS[arena]!.id, part: 0 });
      expect(art.tapExtra(500, y, PHONE.css)).toBeNull();
    }
  });
  it('has a round spot of 24 CSS pixels on the screen, whatever the stretch of the art', () => {
    for (const { scale, css } of [PHONE, UPRIGHT]) {
      const { art, front } = stage('moon', { scale });
      front(null);
      const middle = 448 - 21 / 0.65, reach = 24 / css;
      for (const k of [0.95, 1.05]) {
        const found = k < 1 ? { id: 'flower', part: 0 } : null;
        expect(art.tapExtra(59 + reach * k / scale, middle, css)).toEqual(found);
        expect(art.tapExtra(59, middle - reach * k, css)).toEqual(found);
      }
    }
  });
  it('follows the cat across the roof and stays where the walk ended', () => {
    const { art, front } = stage('city');
    front(state('cat', { turn: 60 * 10 }));
    expect(art.tapExtra(69, 127, PHONE.css)).toEqual({ id: 'cat', part: 0 });
    expect(art.tapExtra(24, 127, PHONE.css)).toBeNull();
    front(state('cat', { turns: 1 }));
    expect(art.tapExtra(69, 127, PHONE.css)).toEqual({ id: 'cat', part: 0 });
    front(state('cat', { turns: 1, turn: 60 * 10 }));
    expect(art.tapExtra(24, 127, PHONE.css)).toEqual({ id: 'cat', part: 0 });
  });
  it('puts the flower beside the flag pole on a desktop, where the usual place is behind it', () => {
    const { art, front } = stage('moon', { scale: 0.96 });
    front(null);
    const reach = 24 / 0.8, middle = 448 - 21 / 0.65, x = (500 * 0.96 - 400 - 21 / 0.65) / 0.96;
    expect(art.tapExtra(x + reach * 0.95 / 0.96, middle, 0.8)).toEqual({ id: 'flower', part: 0 });
    expect(art.tapExtra(x + reach * 1.05 / 0.96, middle, 0.8)).toBeNull();
  });
  it('is gone with the gimmicks off', () => {
    const { art, front } = stage('city', { gimmicks: false });
    expect(front(state('cat'))).toBe(front(null));
    expect(art.tapExtra(24, 127, PHONE.css)).toBeNull();
  });
});

describe('reduced motion', () => {
  it('stands still: time and a turn change nothing', () => {
    for (const arena of ['city', 'moon', 'snow', 'jungle'] as const) {
      const id = ARENA_EXTRAS[arena]!.id, { front } = stage(arena), rest = front(state(id), 1, true);
      expect(front(state(id), 9, true)).toBe(rest);
      expect(front(state(id, { turn: 300 }), 9, true)).toBe(rest);
      const answer = front(state(id, { tap: 10 }), 1, true);
      expect(answer).not.toBe(rest);
      expect(front(state(id, { tap: 90 }), 9, true)).toBe(answer);
      expect(front(null, 9, true)).toBe(rest);
    }
  });
  it('still shows what the match changed', () => {
    const { front } = stage('moon');
    expect(front(state('flower', { step: 2 }), 1, true)).not.toBe(front(state('flower'), 1, true));
  });
});

describe('between two ticks', () => {
  function halfway(from: Partial<ArenaExtra>, to: Partial<ArenaExtra>) {
    const source = { ...createFxState(), extra: state('cat', from), clouds: [], glitter: [], sandTex: {} as HTMLCanvasElement }, blend = createDecorInterpolator(source);
    blend.capture();
    source.extra = state('cat', to);
    return blend.view(0.5).extra!;
  }
  it('draws a running turn halfway', () => {
    expect(halfway({ turn: 100, ballX: 200 }, { turn: 101, ballX: 220 })).toMatchObject({ turn: 100.5, ballX: 210 });
  });
  it('starts a turn, a tap and a new match at their own values', () => {
    expect(halfway({ turn: -1 }, { turn: 0 }).turn).toBe(0);
    expect(halfway({ tap: -1 }, { tap: 0 }).tap).toBe(0);
    expect(halfway({ match: 1, step: 4 }, { match: 2, step: 0 }).step).toBe(0);
    expect(halfway({ turn: 755 }, { turn: -1, turns: 1 }).turn).toBe(-1);
  });
});

describe('the prairie dogs', () => {
  const up = (more: Partial<ArenaExtra> = {}) => state('dogs', { turn: 300, end: 738, ...more });
  it('are only there during a turn, and each has its own tap spot', () => {
    const { art, front } = stage('canyon');
    front(null);
    for (const x of [32, 56, 77]) expect(art.tapExtra(x, 488, PHONE.css)).toBeNull();
    front(up());
    expect([32, 56, 77].map(x => art.tapExtra(x, 488, PHONE.css)?.part)).toEqual([0, 1, 2]);
  });
  it('stand left of the flag pole on a desktop', () => {
    const { art, front } = stage('canyon', { scale: 0.96 });
    front(up());
    const pole = 500 - 400 / 0.96, reach = 15 / 0.8 / 0.96;
    expect(art.tapExtra(pole - 20 + reach * 0.9, 500, 0.8)?.part).toBe(2);
    expect(art.tapExtra(77 + reach * 0.9, 500, 0.8)).toBeNull();
  });
  it('cannot be tapped while they hide', () => {
    const { art, front } = stage('canyon');
    front(up({ ducks: [-1, 60, -1] }));
    expect([32, 77].map(x => art.tapExtra(x, 488, PHONE.css)?.part)).toEqual([0, 2]);
    expect(art.tapExtra(56, 488, PHONE.css)?.part).not.toBe(1);
    front(up({ smash: 40 }));
    for (const x of [32, 56, 77]) expect(art.tapExtra(x, 488, PHONE.css)).toBeNull();
  });
  it('go down without a jump when the plan ends their turn, and none comes up late', () => {
    const { art, front } = stage('canyon');
    const out = (turn: number, end: number) => { front(up({ turn, end })); return [32, 56, 77].map(x => art.tapExtra(x, 488, PHONE.css)?.part).filter((part, i) => part === i); };
    // All three are out: they look the same in the tick after, then they go down one by one.
    expect(front(up({ turn: 300, end: 300 + 59 }))).toBe(front(up({ turn: 300 })));
    expect(out(320, 359)).toEqual([1, 2]);
    expect(out(358, 359)).toEqual([]);
    // Only the first one is out after 0.95 seconds. The others stay behind the rock.
    for (let turn = 57; turn < 57 + 59; turn++) expect(out(turn, 57 + 59).filter(part => part! > 0)).toEqual([]);
  });
  it('stand on the screen of an upright phone', () => {
    const { art, front } = stage('canyon', { scale: UPRIGHT.scale });
    front(up());
    // The first one is the leftmost. A tap 8 CSS pixels from the screen edge reaches it.
    expect(art.tapExtra(8 / UPRIGHT.css / UPRIGHT.scale, 485, UPRIGHT.css)?.part).toBe(0);
  });
});

describe('the cuckoo and the chameleon', () => {
  it('opens the shutters for a call and keeps them shut with reduced motion', () => {
    const { front } = stage('snow'), rest = front(state('cuckoo'));
    expect(front(state('cuckoo', { call: 70, calls: 2 }))).not.toBe(rest);
    expect(front(state('cuckoo', { call: 70, calls: 2 }), 1, true)).toBe(front(state('cuckoo'), 1, true));
  });
  it('shows the colour of the last scorer, with reduced motion too', () => {
    const { front } = stage('jungle');
    for (const reduced of [false, true]) expect(front(state('chameleon', { to: '#ff7a1a', tint: 78 }), 1, reduced)).toContain('#ff7a1a');
    expect(front(state('chameleon'))).not.toContain('#ff7a1a');
  });
});

describe('the dragon and the lighthouse keeper', () => {
  const lily = (more: Partial<ArenaExtra> = {}) => state('dragon', { turn: 180, end: 690, ...more });
  /** Where the lily is, in art units, `swum` seconds into its swim of 81 phone pixels. */
  const lilyX = (swum: number) => 930 - (81 - 15 * swum) / 0.65 / PHONE.scale;
  it('shows nothing of the dragon between its turns', () => {
    const { front } = stage('lake'), rest = front(null);
    expect(front(state('dragon'))).toBe(rest);
    expect(front(lily())).not.toBe(rest);
    expect(rest).not.toContain('#6fce62');   // the green of the lily
    expect(front(lily())).toContain('#6fce62');
  });
  it('has its tap spot on the swimming lily, until the dragon comes up', () => {
    const { art, front } = stage('lake');
    front(null);
    expect(art.tapExtra(lilyX(3), 410, PHONE.css)).toBeNull();
    front(lily());
    expect(art.tapExtra(lilyX(3), 410, PHONE.css)).toEqual({ id: 'dragon', part: 0 });
    front(lily({ turn: 400, stop: 180 }));
    expect(art.tapExtra(lilyX(3), 410, PHONE.css)).toBeNull();
  });
  it('does not come up any more when the dive has begun', () => {
    const { front } = stage('lake'), colour = '#ffb84d';
    expect(front(lily({ turn: 420 }))).toContain('#ff8d9d');
    // The turn ends 0.1 seconds before the dragon would come up: no head shows until it is over.
    for (let turn = 318; turn < 318 + 90; turn += 6) expect(front(lily({ turn, end: 318 + 90 }))).not.toContain('#ff8d9d');
    expect(front(lily({ turn: 318, end: 318 + 90 }))).toContain(colour);
  });
  it('keeps both figures clear of the flag poles at every width', () => {
    // Upright, around 0.86 where the pole stands at the edge of the art, a desktop, the widths at which a pole crosses the keeper, and a phone.
    for (const scale of [0.8, 0.86, 0.96, 1.04, 1.1, 1.17, 1.24, 1.3]) {
      const px = 1 / 0.65 / scale, left = 500 - 400 / scale, right = 500 + 400 / scale;
      const cove = stage('cove', { scale }), lake = stage('lake', { scale });
      cove.front(null); lake.front(lily({ turn: 323 }));
      const middle = (art: ReturnType<typeof stage>['art'], y: number) => {
        const hits = Array.from({ length: 1000 }, (_, x) => x).filter(x => art.tapExtra(x, y, 0.65));
        return (hits[0]! + hits.at(-1)!) / 2;
      };
      const keeper = middle(cove.art, 382), dragon = middle(lake.art, 410);
      expect(left < keeper - 25 * px || left > keeper + 40 * px, `keeper at ${scale.toFixed(2)}`).toBe(true);
      expect(Math.abs(dragon - right) > 17 * px, `dragon at ${scale.toFixed(2)}`).toBe(true);
      expect(dragon + 17 * px, `dragon inside the art at ${scale.toFixed(2)}`).toBeLessThan(1002);
    }
  });
  it('holds up another thing each time, with reduced motion too', () => {
    const { front } = stage('cove');
    for (const reduced of [false, true]) {
      const seen = [0, 1, 2, 3].map(turns => front(state('keeper', { tap: 120, turns }), 1, reduced));
      expect(new Set(seen).size).toBe(4);
      expect(front(state('keeper', { tap: 120, turns: 4 }), 1, reduced)).toBe(seen[0]);
    }
    expect(front(state('keeper', { tap: 60 }), 1, true)).toBe(front(state('keeper', { tap: 200 }), 2, true));
  });
});

describe('the bird and the sweeper of the stadium', () => {
  const alone = (more: Partial<ArenaExtra> = {}) => state('sweeper', { turn: 230, end: 690, ...more });
  it('shows nothing between their visits or with reduced motion', () => {
    const { front } = stage('stadium'), rest = front(null);
    expect(front(state('sweeper'))).toBe(rest);
    expect(front(alone())).not.toBe(rest);
    expect(front(state('sweeper', { call: 200 }))).not.toBe(rest);
    expect(front(alone(), 1, true)).toBe(front(null, 1, true));
  });
  it('lets the bird walk beside the court on a wide phone and in front of it elsewhere', () => {
    for (const [scale, y, world] of [[PHONE.scale, 494, -249 + 92 / 0.65], [0.96, 548, 150], [0.8, 548, 150]] as const) {
      const { art, front } = stage('stadium', { scale }), x = (world - (400 - 500 * scale)) / scale;
      front(null);
      expect(art.tapExtra(x, y - 9, 0.65)).toBeNull();
      front(alone());
      expect(art.tapExtra(x, y - 9, 0.65), `at ${scale}`).toEqual({ id: 'sweeper', part: 0 });
      expect(art.tapExtra(x, y - 60, 0.65)).toBeNull();
    }
  });
  it('shows the hop after a tap while the bird walks and while it stands', () => {
    const { front } = stage('stadium');
    for (const turn of [100, 230, 400]) expect(front(alone({ turn, tap: 21 })), `at ${turn}`).not.toBe(front(alone({ turn })));
  });
  it('sends the bird back from where it is when the plan ends its turn', () => {
    const { art, front } = stage('stadium', { scale: 0.8 });
    const place = (turn: number, end: number) => { front(alone({ turn, end })); const hits = Array.from({ length: 400 }, (_, x) => x).filter(x => art.tapExtra(x, 540, 0.65)); return hits.length ? hits.at(-1)! : -1; };
    const before = place(120, 690);
    expect(Math.abs(place(120, 480) - before)).toBeLessThan(3);
    let last = before;
    for (let turn = 126; turn < 300; turn += 6) { const now = place(turn, 480); expect(now).toBeLessThanOrEqual(last); last = now; }
  });
  it('keeps the sweeper left of the flag pole at every width that shows it', () => {
    for (const scale of [1.1, 1.17, 1.24, 1.3]) {
      const { art, front } = stage('stadium', { scale }), pole = 500 - 400 / scale;
      front(state('sweeper', { call: 200 }));
      const hits = Array.from({ length: 1000 }, (_, x) => x).filter(x => art.tapExtra(x, 465, 0.65));
      expect((hits.at(-1)! + Math.max(hits[0]!, hits.at(-1)! - 48 / 0.65 / scale)) / 2 + 28 / 0.65 / scale, `at ${scale}`).toBeLessThan(pole);
    }
    const { front } = stage('stadium', { scale: 0.96 });
    expect(front(state('sweeper', { call: 200 }))).toBe(front(null));
  });
});
