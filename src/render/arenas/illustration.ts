import type { WeekDecor } from './week-decor';
import type { Arena } from '../../config/arenas';
import { LABEL_FONT } from '../../config/constants';
import type { Daytime } from '../../config/sky';
import type { FxFlags } from '../../config/types';
import type { Gimmick, GimmickType } from '../../config/gimmick-state';
import { brushes, type Paint } from './brushes';
import { ACTOR_TICKS_PER_SECOND, WAVE_BREAK_SECONDS, type ArenaActor, type ArenaActorId } from '../../config/arena-actors';
import type { ArenaExtra, ArenaExtraId } from '../../config/arena-extras';
import { discoveries, type Bottle } from './discoveries';
import { extraPainter } from './extras';
import { fadeMask } from './fade';
import { RISE, SKY_FADE, SKY_TOP } from './height';
import { visitorPainter } from './visitors';

interface Spot {
  kind: string;
  x: number;
  y: number;
  id?: string;
  key?: string;
  on?: boolean;
}
interface Pulse extends Spot {
  age: number;
  life: number;
  slot?: number;
  from?: number;
  hidden?: boolean;
}
/** One cached pass: 1000 art units wide, from `top` units above y = 0 down to y = 600. */
interface Pass { canvas: HTMLCanvasElement; top: number }
interface Layers {
  sky?: Pass;
  water?: Pass;
  basin?: Pass;
  /** Middle scenery of arenas without water (skyline, stands, ridges): behind the gimmicks like the sky, unlike the beach and foreground. */
  mid?: Pass;
  clouds: number[][];
  lamps: [number, number, number, number, boolean][];
  panes: (Spot & { id: string; w: number; h: number })[];
}
const { sin, cos, PI, floor, abs, sqrt } = Math,
  TAU = 2 * PI;
/** How much further the ground below reaches past the 1000 x 600 art, in art units. It fades out into the page. */
const EXTEND_BOTTOM = 208;
/** Water motion: every swell, ripple and foam edge moves this much more than the art drawn for the first look. */
const SWELL = 1.65;
/** The front pass of every arena is solid from y = 465 (the ground), so the passes behind it are painted only down to here. */
const GROUND_FROM = 470;
/** A wide, faint cloud at every so many units above y = 0. The lowest one drifts. */
const HIGH_CLOUDS = 130;
/** Clouds drift this much faster than in v0.32.0. */
const CLOUD_SPEED = 1.6;
/** The rover against its drawing, so that it fits the domes and the dish of the station (#2942), and the line it drives on. */
const ROVER_SIZE = 0.58,
  ROVER_GROUND = 559;
const skyIds: Daytime[] = ['noon', 'dusk', 'night', 'dawn', 'afternoon', 'deepnight'];
const settings: Arena[] = ['city', 'stadium', 'jungle', 'snow', 'canyon', 'lake', 'moon', 'cove', 'beach'];
function surface(w: number, top = 0) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = Math.round((w * (600 + top)) / 1000);
  return c;
}

/** One bounded set of cached passes per active court. Coordinates are in a 1000 × 600 illustration, which goes on `top` units above y = 0. */
/** When the stadium crowd did its last wave, in seconds of the match. The match keeps it, because the art is built again for a turned screen, a zoom step or a new time of day. */
export interface CrowdRest { lastWave: number }

export function createIllustration(target: CanvasRenderingContext2D, key: Arena, daytime: Daytime, fx: FxFlags, width = 1000, sceneScale = 1, bottle: Bottle = { spent: () => false, spend() {} }, top = 0, crowd: CrowdRest = { lastWave: -Infinity }, decor?: WeekDecor) {
  const selected = settings.indexOf(key),
    timeId = skyIds.indexOf(daytime),
    light = [0, 1, 2, 1, 0, 2][timeId];
  let seed = 0;
  const visitor = visitorPainter(target);
  const layers: Layers = { clouds: [], lamps: [], panes: [] };
  let collecting: Layers | null = layers;
  let sun: { x: number; y: number; r: number } | undefined;
  const unit = width / 1000,
    rise = Math.min(top, RISE[key]?.front ?? 0),
    midRise = Math.min(top, RISE[key]?.mid ?? 0);
  const work = surface(width, top);
  let ctx = work.getContext('2d')!;
  ctx.scale(unit, work.height / (600 + top));
  if (top) ctx.translate(0, top);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  let { local, alpha, paint, rect, oval, dot, path, poly, line, grad, glow, star } = brushes(ctx);
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const range = (min: number, max: number) => min + (max - min) * rand();
  const pick = <T>(list: T[]) => list[floor(rand() * list.length)];
  const tone = <T>(day: T, evening: T, night: T) => [day, evening, night][light];
  /** Scenery that keeps one look from dawn to dusk and has its own colours in moonlight. */
  const moonlit = <T>(day: T, night: T) => (light === 2 ? night : day);
  const ink = '#1d2340';
  // Project height onto the sand. Small objects share the same light as the posts and the net.
  function sunlight() {
    const [sx, sy, opacity] = [
      [0.31, 0.76, 0.19],
      [1.39, 1.56, 0.237],
      [0.57, 0.96, 0.115],
      [-1.32, 1.46, 0.22],
      [0.84, 1.09, 0.204],
      [-0.41, 0.84, 0.095],
    ][timeId];
    // The original Beach has the moon on the left at night and on the right at deep night.
    return { sx: key === 'beach' && light === 2 ? -sx : sx, sy, opacity };
  }
  function groundCast(x: number, y: number, w: number, h: number, air = 0) {
    if (!fx.shadows || h <= 0) return;
    const { sx, sy, opacity } = sunlight();
    const dx = -0.95 * sx,
      dy = 0.16 * sy,
      a = air + h * 0.45;
    ctx.save();
    ctx.translate(x + a * dx, y + a * dy);
    ctx.transform(1, 0, dx * h * 0.5, dy * h * 0.5 + 2, 0, 0);
    alpha(opacity, () => oval(0, 0, w, 1, '#291340'));
    ctx.restore();
  }
  function prop(x: number, y: number, kind: 'palm' | 'umbrella' | 'pine' | 'cactus' | 'post' | 'block', height: number, width: number) {
    const { sx, sy, opacity } = sunlight();
    if (!fx.shadows) return;
    const dx = -0.95 * sx * height,
      dy = 0.16 * sy * height;
    ctx.save();
    ctx.translate(x, y);
    ctx.transform(width, 0, dx, dy, 0, 0);
    ctx.globalAlpha *= opacity * 0.9;
    const shape = {
      palm: 'M-.1 0Q-.16 .42 -.055 .88 Q-.38 .68 -.95 .72 Q-.4 .76 -.22 .88 Q-.68 .85 -1.05 1.04 Q-.42 .92 -.12 .96 Q-.5 1.01 -.68 1.25 Q-.39 1.04 0 1 Q.34 1.04 .59 1.21 Q.4 1.04 .27 .99 Q.76 1.03 1.1 .92 Q.51 .96 .27 .91 Q.64 .83 .83 .65 Q.38 .83 .07 .87 Q.15 .42 .1 0Z',
      umbrella: 'M-.052 0 L-.046 .73 Q-.49 .68 -1 .76 Q-.86 1.03 0 1.1 Q.85 1.02 1 .76 Q.48 .68 .046 .73 L.05 0Z',
      pine: 'M-.14 0V.13H-1L-.53 .36H-.86L-.33 .59H-.56L0 1 .56 .59H.33L.86 .36H.53L1 .13H.14V0Z',
      cactus:
        'M-.22 0V.32 Q-1 .31 -1 .65V.75Q-.81 .84 -.67 .73V.59Q-.65 .46 -.22 .47V.96Q0 1.11 .22 .96V.61Q.67 .61 .64 .8Q.8 .94 .96 .81Q1 .5 .22 .47V0Z',
      post: 'M-1 0V1H1V.99L7 .963 1 .929V0Z',
      block: 'M-1 0L-.87 .54 -.52 .57 -.47 1H.43L.64 .89 .7 .36H1V0Z',
    }[kind];
    path(shape, key === 'snow' ? '#324d9c' : '#34194c');
    ctx.restore();
  }
  function settingShadows() {
    switch (key) {
      case 'cove':
        prop(34, 484, 'palm', 247, 91);
        prop(960, 478, 'palm', 196, 77);
        break;
      case 'snow':
        for (const x of [8, 988]) prop(x, 531, 'pine', 145, 43);
        break;
      case 'canyon':
        if (!collecting?.panes) desertPlants.forEach(plantShadow);
        break;
      case 'jungle':
        for (const x of [14, 973]) prop(x, 475, 'palm', 214, 104);
        break;
      case 'lake':
        for (let x = 14; x < 1000; x += 97) prop(x, 465, 'block', 18, 4.5);
        break;
      case 'city':
        for (const x of [32, 965]) prop(x, 465, 'block', 87, 46);
        break;
    }
  }
  function objectShadow(g: Gimmick) {
    const key = g.type;
    const table: Partial<Record<GimmickType, number[]>> = {
      worm: [9, 44 * Math.min(1, g.t / 60, (240 - g.t) / 60), 0],
      turtle: [14, 18, 6],
      crab: [17, 17, 7],
      partyCrab: [17, 36, 7],
      castle: [28, 39 * (1 - 0.85 * Math.min(1, (g.type === 'castle' ? g.fall : 0) / 30)), 0],
      seal: [23, 18, 5],
      clam: [13, 17, 3],
      starfish: [15, 5, 4],
      hermitCrab: [11, 20, 6],
      hedgehog: [12, 20, 6],
      bunny: [14, 33, 6],
      snowman: [15, 58, 5],
      pumpkins: [24, 25, 1],
    };
    const base = table[key];
    if (base) groundCast(g.x, g.y + base[2], base[0], base[1]);
  }

  // The static paint passes omit these props on the main canvas. Their animation is independent of the rally.
  const switchedPanes = new Map<string, boolean>(),
    arms = new Map<string, boolean>(),
    pulses: Pulse[] = [];
  const desertPlants = [
    [161, 457, 169],
    [45, 458, 102],
    [244, 462, 44],
    [768, 460, 55],
    [842, 458, 163],
    [965, 452, 113],
  ];
  const grove: Record<string, { x: number; y: number; side: number; floor: number; fruit: number[][] }> = {
    beach: {
      x: 884,
      y: 99,
      floor: 535,
      side: -1,
      fruit: [
        [900, 94, 15],
        [873, 105, 14],
        [892, 115, 13],
      ],
    },
    west: {
      x: 54,
      y: 84,
      floor: 548,
      side: 1,
      fruit: [
        [39, 83, 14],
        [68, 83, 14],
        [54, 96, 15],
      ],
    },
    east: {
      x: 948,
      y: 231,
      floor: 542,
      side: -1,
      fruit: [
        [939, 233, 10],
        [957, 233, 10],
        [948, 241, 10],
      ],
    },
  };
  const pendants = [
    [60, 204],
    [163, 124],
    [277, 76],
    [940, 204],
    [837, 124],
    [723, 76],
  ];
  function addPulse(kind: string, spot: { x: number; y: number }, life: number, fields: Partial<Pulse> = {}) {
    // A flurry of taps may retire old ripples, but must never refill the palms early.
    if (pulses.length >= 36) pulses.splice(pulses.findIndex((e) => e.kind !== 'fruit'), 1);
    pulses.push({ ...spot, kind, age: 0, life, ...fields });
  }
  function agePulses(dt: number) {
    for (let i = pulses.length - 1; i >= 0; i--) {
      pulses[i].age += dt;
      if (pulses[i].age >= pulses[i].life) pulses.splice(i, 1);
    }
  }
  function coconut(x: number, y: number, r: number, spin = 0) {
    local(x, y, r / 14, () => {
      const lit = sunlight().sx > 0 ? 1 : -1;
      oval(0, 0, 13, 14.4, tone('#743e39', '#672e43', '#291d3a'), 0.42);
      oval(2 * lit, -2, 11.35, 12.4, tone('#b16a3d', '#ab4f3e', '#45315a'), 0.42);
      oval(6 * lit, -7, 4.8, 2.4, tone('#f2b768', '#f89359', '#736496'), 0.76 * lit);
      local(
        0,
        0,
        1,
        () => {
          for (const [a, b] of [
            [-5, -3],
            [-1, -5],
            [-2, 0],
          ])
            dot(a, b, 1.5, tone('#62342b', '#4d1f39', '#201836'));
          path('M7 1 Q8 6 3 10', null, '#3f1e383f', 1.45);
        },
        spin
      );
    });
  }
  function palmFruit(key: string) {
    const tree = grove[key];
    tree.fruit.forEach(([x, y, r], slot) => {
      const event = pulses.find((e) => e.kind === 'fruit' && e.key === key && e.slot === slot);
      const scale = event ? Math.max(0, 1 - (event.life - event.age) / 0.25) : 1;
      if (scale > 0.01) coconut(x, y, r * scale);
    });
  }
  function fallingNut(e: Pulse) {
    const { side, floor: ground } = grove[e.key!],
      [x0, y0, r] = grove[e.key!].fruit[e.slot!];
    const t = e.age,
      land = ground - r;
    const g = 1420,
      drop = sqrt((2 * (land - y0)) / g),
      bounce = Math.max(0, t - drop);
    let x = x0 + side * (t <= drop ? t * 82 : drop * 82 + 54 * (1 - Math.exp(-2 * bounce)));
    const thief = e.key === 'beach' && !e.hidden && t > 1.17;
    if (thief) x += side * Math.max(0, t - 1.42) * 51;
    let y = y0 + 0.5 * g * t * t;
    if (t > drop) {
      const u = bounce < 0.48 ? bounce : bounce - 0.48;
      y = bounce >= 0.71 ? land : land - 0.5 * g * u * ((bounce < 0.48 ? 0.48 : 0.23) - u);
    }
    e.x = x;
    e.y = y;
    const impact = t < drop ? 0 : Math.max(0, 1 - abs(bounce - 0.035) / 0.05);
    alpha(Math.min(1, (e.life - t) * 3.4), () => {
      groundCast(x, ground, r, 2 * r, land - y);
      if (thief) {
        const crabX = x - side * (r + 15 + Math.max(0, 1.42 - t) * 92);
        groundCast(crabX, ground, 14, 15);
        local(crabX, ground - 6, 0.78, () =>
          visitor({ type: 'crab', x: 0, y: 0, t: t * 60, dir: side, done: false, variant: 'red', v: 1 }, false)
        );
      }
      if (bounce > 0 && bounce < 0.36) spray(x0 + side * drop * 82, ground, bounce / 0.36, '#ffe6a1', 13, 39);
      local(x, y, 1 + impact * 0.18, () => coconut(0, 0, r, t * side * 6.4), 0, 1 - impact * 0.18);
    });
  }
  function spray(x: number, y: number, u: number, col: string, count = 9, r = 32) {
    alpha(1 - u * u, () => {
      for (let i = 0; i < count; i++) {
        const dx = (i / (count - 1) - 0.5) * 2 * r,
          dy = (0.4 + 0.24 * (i % 4)) * r;
        const xx = x + dx * u,
          yy = y - 3.7 * dy * u * (1 - u);
        oval(xx, yy, 1.4 + (i % 3) * 0.65, 2.7, col, dx * 0.026);
      }
    });
  }
  function circlePulse(x: number, y: number, u: number, r: number, flat = false) {
    const size = r * (0.23 + 0.82 * (1 - (1 - u) * (1 - u)));
    alpha(1 - u, () => {
      oval(x, y, size, flat ? size * 0.22 : size, null, 0, '#1b385d4c', 5);
      oval(x, y, size, flat ? size * 0.22 : size, null, 0, '#fffeed', 2.45);
      if (!flat)
        for (let i = 0; i < 5; i++) {
          const a = (i * TAU) / 5 + 0.33,
            d = size + 9 + 7 * u;
          star(x + cos(a) * d, y + sin(a) * d, 5.2 * (1 - u * 0.68), i % 2 ? '#ffda3b' : '#ffffff');
        }
    });
  }
  function paneAt(x: number, y: number, max = 13) {
    let target = null,
      best = max ** 2;
    for (const p of layers.panes) {
      const dx = Math.max(0, abs(p.x - x) - p.w / 2),
        dy = Math.max(0, abs(p.y - y) - p.h / 2);
      const distance = dx * dx + dy * dy;
      if (distance < best) {
        best = distance;
        target = p;
      }
    }
    return target;
  }
  function rememberPane(x: number, y: number, w: number, h: number, on: boolean) {
    if (!collecting?.panes || x + w < 0 || x >= 1000) return;
    collecting.panes.push({ kind: 'window', x: x + w / 2, y: y + h / 2, w, h, on, id: x.toFixed(2) + '/' + y.toFixed(2) });
  }
  function coverPanes(x: number, y: number, w: number, h: number) {
    if (collecting?.panes) collecting.panes = collecting.panes.filter((p) => p.x < x || p.x > x + w || p.y < y || p.y > y + h);
  }
  function switchedWindows() {
    for (const p of layers.panes) {
      if (!switchedPanes.has(p.id)) continue;
      const on = switchedPanes.get(p.id);
      const x = p.x - p.w / 2,
        y = p.y - p.h / 2;
      if (on) glow(p.x, p.y, Math.max(15, p.w * 1.6), '#ffb438a0');
      rect(x - 0.4, y - 0.4, p.w + 0.8, p.h + 0.8, on ? '#fff5b4' : tone('#284177', '#38265a', '#151737'), 0.9);
      if (on) rect(x, p.y, p.w, p.h * 0.5, '#ffcd55', 0.5);
    }
  }
  function armValue(id: string) {
    const end = arms.get(id) ? -1 : 1;
    const e = pulses.find((a) => a.kind === 'flip' && a.id === id);
    if (!e) return end;
    const p = e.age / e.life;
    return end + ((e.from ?? 1) - end) * Math.pow(1 - p, 3) * cos(5.3 * p);
  }
  function plantShadow([x, , h]: number[], index: number) {
    if (!fx.shadows) return;
    const sun = sunlight(),
      unit = h / 100;
    ctx.save();
    ctx.translate(x, 465);
    ctx.transform(unit, 0, unit * 0.95 * sun.sx, -unit * 0.16 * sun.sy, 0, 0);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -94);
    for (const s of [-1, 1]) {
      const y = s < 0 ? -47 : -36,
        k = armValue(index + '/' + s);
      ctx.moveTo(0, y);
      ctx.quadraticCurveTo(s * 26, y + 3 * k, s * 26, y - 12 * k);
      ctx.lineTo(s * (26 + 10 * (1 - k * k)), y - 24 * k);
    }
    ctx.globalAlpha *= sun.opacity;
    paint(null, '#34194c', 13);
    ctx.restore();
  }
  function desertCactus([x, y, h]: number[], index: number) {
    const c = tone('#296558', '#4d4a47', '#28234d');
    local(x, y, h / 100, () => {
      for (const s of [-1, 1]) {
        const yr = s < 0 ? -47 : -36,
          k = armValue(index + '/' + s);
        local(
          0,
          yr,
          s,
          () => {
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.quadraticCurveTo(26, 3 * k, 26, -12 * k);
            ctx.lineTo(26 + 10 * (1 - k * k), -24 * k);
            paint(null, c, 11);
            line('#f4b65f77', 1.9, 23, -12 * k, 23 + 10 * (1 - k * k), -24 * k);
            if (s === 1)
              local(
                26 + 10 * (1 - k * k),
                -24 * k,
                1,
                () => {
                  for (const j of [-1, 0, 1]) oval(j * 4, -7, 3, 6, '#ff6263', j * 0.66);
                  dot(0, -4, 2.8, '#ffcb46');
                },
                ((1 - k) * PI) / 2
              );
          },
          0,
          1
        );
      }
      line(c, 14, 0, 0, 0, -94);
      line('#f4b65f77', 2, sunlight().sx > 0 ? 3 : -3, -9, sunlight().sx > 0 ? 3 : -3, -94);
    });
  }
  function cactusSpot(x: number, y: number): Spot | null {
    let spot: Spot | null = null,
      best = Infinity;
    desertPlants.forEach(([cx, base, h], i) => {
      const scale = h / 100;
      for (const s of [-1, 1]) {
        const id = i + '/' + s,
          dx = x - cx,
          side = dx === 0 ? 1 : Math.sign(dx);
        const root = base - (s < 0 ? 47 : 36) * scale;
        const armHit = side === s && abs(dx) < scale * 34 + 14 && abs(y - root) < scale * 33 + 12;
        const trunk = abs(dx) < scale * 8 + 9 && y > base - h - 8 && y < base + 6;
        if (!armHit && !trunk) continue;
        const distance = armHit ? abs(dx - s * 26 * scale) + 0.45 * abs(y - root) : 90 + abs(dx) + (s === side ? 0 : 1);
        if (distance < best) {
          spot = { kind: 'flip', id, x: cx + s * 26 * scale, y: root };
          best = distance;
        }
      }
    });
    return spot;
  }

  function stars(n: number) {
    for (let i = 0; i < n; i++) {
      const x = rand() * 1000,
        y = rand() * 420;
      alpha(range(0.22, 0.9), () => (i % 13 === 0 ? star(x, y, range(1.7, 4.4), '#fffce7') : dot(x, y, range(0.35, 1.35), '#e8ffff')));
    }
  }
  /** The sky above y = 0: a little deeper with the height, with the stars of the sky below at the same density. */
  function skyAbove(count: number) {
    if (!top) return;
    rect(0, -top, 1000, top, grad(-SKY_TOP, 0, '#07123f80', '#07123f00'));
    const before = seed;
    for (let i = 0; i < (count * top) / 420; i++) {
      const x = rand() * 1000,
        y = -rand() * top;
      alpha(range(0.22, 0.9), () => (i % 13 === 0 ? star(x, y, range(1.7, 4.4), '#fffce7') : dot(x, y, range(0.35, 1.35), '#e8ffff')));
    }
    seed = before;
  }
  /** Light over the whole picture, in the front pass. Above that pass it goes straight onto the sky and onto what stands before it. */
  function wash(paintIn: (b: ReturnType<typeof brushes>) => void) {
    paintIn({ local, alpha, paint, rect, oval, dot, path, poly, line, grad, glow, star });
    for (const pass of [layers.sky, layers.mid]) {
      if (!pass || pass.top <= rise) continue;
      const g = pass.canvas.getContext('2d')!;
      g.save();
      g.scale(unit, unit);
      g.translate(0, pass.top);
      g.beginPath();
      g.rect(0, -pass.top, 1000, pass.top - rise);
      g.clip();
      if (pass === layers.mid) g.globalCompositeOperation = 'source-atop';
      paintIn(brushes(g));
      g.restore();
    }
  }
  const tint = (...colors: string[]) => wash((b) => b.rect(0, -top, 1000, 600 + top, colors.length > 1 ? b.grad(0, 600, ...colors) : colors[0]));
  /** A ray of the sun. On a tall screen its far end shows, so there it fades out. */
  const ray = (color: string, x: number, y: number, length: number) => {
    if (!top) return color;
    const g = ctx.createRadialGradient(x, y, 0, x, y, length);
    g.addColorStop(0.45, color);
    g.addColorStop(1, color.slice(0, 7) + '00');
    return g;
  };
  function cloud(x: number, y: number, s: number, wide = 1) {
    if (collecting) {
      collecting.clouds.push([x, y, s, wide, ctx.globalAlpha]);
      return;
    }
    local(
      x,
      y,
      wide * s,
      () => {
        const hi = tone('#ffffff', '#ffdab2', '#b3c3ff'),
          lo = tone('#d7f4ff', '#ff999e', '#756eb3');
        path(
          'M-144 0 Q-132 -4 -97 -6 Q-89 -16 -68 -13 Q-61 -30 -38 -24 C-21 -57 23 -46 34 -23 Q60 -31 68 -14 Q88 -17 99 -6 Q132 -5 144 0 Q36 5 -144 0Z',
          grad(-37, 1, hi, lo)
        );
        path('M-62 -15 Q-52 -30 -35 -21 Q-24 -43 -3 -42 Q-25 -37 -26 -18 Q-39 -21 -45 -14Z', hi);
        oval(56, 9, 47, 1.6, hi);
        oval(-65, 14, 22, 1, hi);
      },
      0,
      s
    );
  }
  // The backdrop spans the viewport, but the sun, moon and Earth stay round at any aspect ratio.
  function roundSkyObject(x: number) {
    ctx.translate(x, 0);
    ctx.scale(1 / sceneScale, 1);
    ctx.translate(-x, 0);
  }
  function sky(x = 700, y = 205, r = 56, day = ['#318edc', '#72d5f7', '#fff6cb']) {
    const dawn = timeId === 3,
      late = timeId === 4,
      deep = timeId === 5;
    const cols = dawn
      ? ['#4059a8', '#bd9add', '#ffb8a0', '#fff0ad']
      : late
        ? ['#427dce', '#87c9e8', '#ffe6a3']
        : deep
          ? ['#030626', '#0d1750', '#2c367f', '#55467e']
          : tone(day, ['#5646ad', '#dc71b0', '#ff977b', '#ffe79d'], ['#111441', '#303b88', '#836dc4', '#fb96a4']);
    rect(0, -top, 1000, 470 + top, grad(0, 425, ...cols));
    skyAbove(light ? (deep ? 352 : light === 2 ? 150 : 31) : 0);
    const geometrySeed = seed;
    if (light) stars(deep ? 352 : light === 2 ? 150 : 31);
    seed = geometrySeed;
    const sx = dawn ? 1000 - x : late ? x + 71 : deep ? 325 : x;
    const sy = dawn ? y + 7 : late ? 174 : light === 1 ? y : Math.min(y, 109);
    const size = deep ? 24 : dawn ? r * 0.76 : light === 2 ? 31 : light === 0 ? 36 : r;
    if (fx.sun) {
      sun = { x: sx, y: sy, r: size };
      ctx.save();
      roundSkyObject(sx);
      glow(sx, sy, light === 2 ? 130 : 285, tone('#fffccf95', '#ffcf748f', '#bac4ff64'));
      if (light !== 2) {
        for (let i = 0; i < 14; i++) local(sx, sy, 1, () => poly(ray('#fff4c10a', 0, 0, 395), 0, 0, -13, -395, 50, -395), (i * TAU) / 14);
      }
      dot(sx, sy, size * 1.14, '#fffada22');
      dot(sx, sy, size, light === 2 ? '#fff5cd' : grad(sy - size, sy + size, '#fffde4', '#ffe179'));
      if (light === 2)
        for (const [a, b, z] of [
          [-11, 4, 6],
          [9, 9, 4],
          [12, -12, 6],
          [-4, -14, 2],
        ])
          dot(sx + a, sy + b, z, '#eeddb5');
      ctx.restore();
    }
    for (let i = 0; i < 12; i++) {
      const cx = range(-70, 1040),
        cy = range(65, 298);
      alpha(tone(0.46, 0.51, 0.12) * range(0.44, 1), () => cloud(cx, cy, range(0.42, 1.26), range(1, 1.95)));
    }
    for (let i = 0; i < 28; i++)
      oval(1000 * rand(), range(104, 310), range(8, 83), range(0.4, 2.4), tone('#ffffff4d', '#ffecad54', '#e6ceff12'), -0.014);
    cachePass('sky');
  }
  function water(y: number, palette: string[]) {
    const col = tone(palette, ['#9a70ad', '#eaa0ad', '#ecbbc0'], ['#3c4287', '#395393', '#5083b1']);
    rect(0, y, 1000, 470 - y, grad(y, 470, ...col));
    rect(0, y, 1000, 1.5, '#fff9e591');
    for (let i = 0; i < 330; i++) {
      const x = rand() * 1000,
        yy = range(y, 470);
      oval(x, yy, range(2, 20), range(0.35, 1.3), pick(['#ffffff32', '#feffe054', '#23295419']));
    }
    for (let i = 0; i < 46; i++) {
      const x =
          (key === 'cove'
            ? [674, 674, 674, 326, 745, 325][timeId]
            : key === 'jungle'
              ? [612, 612, 612, 388, 683, 325][timeId]
              : [665, 665, 665, 335, 736, 325][timeId]) +
          range(-1, 1) * range(5, 99),
        yy = range(y, 469);
      oval(x, yy, range(2, 18), range(0.5, 1.8), tone('#ffffeeae', '#fff3989c', '#ffebb360'));
    }
    cachePass('water');
  }
  function floorArt(kind: 'wood' | 'sand' | 'snow' | 'moon' | 'clay') {
    const colors = {
      sand: tone(['#ffe6a5', '#f6c465'], ['#ffdb93', '#ec9962'], ['#e1bd9b', '#ac7e94']),
      snow: tone(['#fffefa', '#a5d6fa'], ['#fff5de', '#edbada'], ['#d7e5ff', '#7a91cf']),
      clay: tone(['#ffdc90', '#df8645'], ['#ffcb7c', '#db7041'], ['#c08189', '#7a536e']),
      wood: tone(['#f4bd88', '#ce8055'], ['#ffc284', '#bd6557'], ['#d68c71', '#754562']),
      moon: tone(['#ecebff', '#9286ba'], ['#fbe1cf', '#ad86b2'], ['#c2c6e7', '#716fa2']),
    }[kind];
    if (kind === 'snow') colors[0] = tone('#edfaff', '#fff2ef', '#bfd0f1');
    rect(0, 465, 1000, 135, grad(465, 600, ...colors));
    if (kind === 'wood') {
      for (let j = 0; j < 7; j++) {
        const y = 465 + j * 23;
        rect(0, y, 1000, 1.8, '#5726438c');
        rect(0, y + 2, 1000, 1, '#ffecac82');
        for (let x = 45 + (j % 2) * 130; x < 1000; x += 278) {
          rect(x, y, 1.6, 23, '#55253b77');
          for (const a of [-7, 7]) dot(x + a, y + 11, 1.6, '#562e4288');
        }
      }
      for (let i = 0; i < 210; i++) oval(rand() * 1000, range(468, 600), range(5, 50), range(0.4, 1.5), '#75344338');
    } else {
      for (let i = 0; i < 4200; i++)
        oval(1000 * rand(), range(466, 600), range(0.36, 1.65), range(0.26, 1), rand() < 0.52 ? '#672f451d' : '#fffad449');
      for (let i = 0; i < 45; i++) {
        const x = rand() * 1000,
          y = range(510, 604),
          w = range(13, 88);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + w * 0.6, y - range(1, 5), x + w, y);
        paint(null, pick(['#69294e18', '#fffbed44']), range(1, 2.2));
      }
      if (kind === 'moon')
        for (const [x, y, w] of [
          [41, 542, 54],
          [973, 576, 77],
          [610, 538, 23],
          [339, 590, 39],
          [143, 562, 20],
          [720, 583, 9],
        ]) {
          oval(x, y, w * 1.09, w * 0.22, '#fff8ff55');
          oval(x, y + 2, w, w * 0.2, '#514e834d');
          oval(x + 3, y + 4, w * 0.85, w * 0.13, '#e3dbfa62');
        }
      if (kind === 'snow') for (let i = 0; i < 31; i++) star(rand() * 1000, range(473, 600), range(2, 6), '#ffffffcd');
    }
    rect(0, 499, 1000, 2, '#45294323');
  }
  function shoreline() {
    path('M0 465 Q60 470 155 465 T299 465 T498 465 T707 465 T876 465 T1050 465', null, '#5887a655', 7);
    path('M0 464 Q60 470 155 464 T299 464 T498 464 T707 464 T876 464 T1050 464', null, '#fffce7bc', 2.4);
  }
  function groundShadow() {
    settingShadows();
  }
  function backdrop(index: number, time: number) {
    seed = 233892 + index * 791;
    if (key === 'beach') {
      newBeach();
      return;
    }
    [city, arena, jungle, snow, canyon, lake, moon, cove][index]();
    if (time === 3) {
      tint('#718ef51f', '#ffaab42c', '#b2acff39');
      wash((b) => b.glow(305, 240, 337, '#ffecaa46'));
    } else if (time === 4) {
      tint('#ffd68006', '#ffac4f38', '#ffd07029');
      wash((b) => b.glow(780, 231, 354, '#ffed9c52'));
    } else if (time === 5) {
      tint('#08092917', '#07073963', '#090c4048');
      if (key === 'moon') stars(213);
    }
    // Fine paper grain, baked only once when lighting or venue changes.
    for (let i = 0; i < 43000; i++) {
      rect(1000 * rand(), 600 * rand(), range(0.38, 1.45), range(0.45, 1.55), i % 2 ? '#fff5dc0c' : '#2316430a');
    }
  }

  function city() {
    sky(674, 226, 73, ['#4698ea', '#97e5ff', '#fff0cb']);
    const far = tone(['#9ec6e0', '#87b3dc', '#718cca'], ['#ed9498', '#ce7294', '#9d5994'], ['#7166a8', '#534e98', '#393e81']);
    const mid = tone('#516caa', '#65467f', '#2b3264'),
      near = tone('#33487e', '#3d3264', '#171e46');
    function block(x: number, y: number, w: number, col: Paint, row: number, _side = 1) {
      const lit = tone('#fffbbe', '#ffe798', '#ffcf80');
      coverPanes(x, y, w, 438 - y);
      rect(x, y, w, 438 - y, col);
      rect(x + (sunlight().sx > 0 ? w * 0.73 : 0), y, w * 0.27, 438 - y, '#ffb96933');
      rect(x, y, w, 2, '#ffd3a55e');
      if (rand() > 0.36) {
        coverPanes(x + w * 0.16, y - 8, w * 0.37, 8);
        rect(x + w * 0.16, y - 8, w * 0.37, 8, col);
        line(col, 1.8, x + w * 0.25, y - 7, x + w * 0.25, y - 22);
      }
      const gap = row < 2 ? 7 : 10;
      for (let i = 4; i < w - 3; i += gap)
        for (let j = y + 8; j < 428; j += gap * 1.45) {
          if (rand() < 0.26) continue;
          const on = rand() < [0.14, 0.42, 0.55][light];
          if (j < 369) rememberPane(x + i, j, gap * 0.56, gap * 0.64, on);
          rect(x + i, j, gap * 0.56, gap * 0.64, on ? lit + 'b2' : '#faf4ff2e');
          if (
            collecting &&
            row === 2 &&
            Number.isInteger(x) &&
            j < 368 &&
            x + i > 0 &&
            x + i < 990 &&
            (i * 3 + Math.floor(j * 2.7)) % 4 === 0
          )
            collecting.lamps.push([x + i, j, gap * 0.56, gap * 0.64, on]);
        }
    }
    for (let k = 0; k < 3; k++) {
      for (let x = -30; x < 1000;) {
        const w = range(22, 52) + k * 5,
          h = range(265 + k * 33, 357 + k * 26) - abs(x - 500) * 0.15;
        block(x, h, w, far[k], k, x < 500 ? 1 : -1);
        x += w + range(-5, 5);
      }
    }
    // Tiered art deco tower and the observation deck on the opposite skyline.
    coverPanes(177, 202, 72, 187);
    coverPanes(815, 182, 34, 214);
    local(213, 150, 1, () => {
      line(mid, 3, 0, -61, 0, 9);
      dot(0, -62, 3, '#ff706c');
      glow(0, -62, 10, '#ff9376b2');
      for (let i = 0; i < 4; i++) {
        const w = 9 + i * 9,
          y = i * 22 - 14;
        rect(-w, y, 2 * w, 283 - y, mid);
        rect(w * 0.57, y, w * 0.43, 280 - y, '#ffa57660');
        rect(-w, y, 2 * w, 2, '#ffdc9c');
      }
      for (let i = -3; i <= 3; i++) rect(i * 8 - 2, abs(i) * 23 + 5, 3.8, 182 - abs(i) * 23, i % 2 ? '#fda78277' : '#f8cb9299');
    });
    for (let i = -3; i <= 3; i++) rememberPane(211 + i * 8, 155 + abs(i) * 23, 3.8, 182 - abs(i) * 23, true);
    local(832, 193, 1, () => {
      line(mid, 4, 0, -88, 0, -12);
      rect(-4, -47, 8, 50, mid);
      dot(0, -88, 3, '#ff7765');
      poly(mid, -4, -27, 4, -27, 16, 215, -16, 215);
      oval(0, 0, 41, 12, mid);
      rect(-30, 0, 60, 11, mid, 4);
      rect(-37, -6, 74, 5, '#ffda8b', 3);
      rect(-25, 7, 50, 2, '#ffae79');
      line('#ffbe8277', 4, -4, 18, -7, 154);
    });
    for (const [x, y, w] of [
      [-16, 142, 107],
      [88, 245, 65],
      [128, 330, 63],
      [255, 303, 85],
      [313, 350, 48],
      [687, 322, 95],
      [776, 361, 72],
      [854, 247, 90],
      [932, 125, 94],
    ]) {
      block(x, y, w, mid, 2, x < 500 ? 1 : -1);
    }
    rememberPane(795, 187, 74, 5, true);
    // Roof tank, radio masts, a few warm shop signs.
    coverPanes(106, 169, 54, 78);
    local(133, 247, 1, () => {
      for (const i of [-1, 1]) line(near, 4, i * 20, 0, -i * 14, -30);
      rect(-20, -63, 40, 43, near, 5);
      poly(near, -26, -60, 0, -76, 26, -60);
      rect(-20, -49, 40, 3, '#feb99488');
      rect(-20, -30, 40, 2, '#feb99488');
    });
    for (const [x, y] of [
      [59, 170],
      [921, 265],
      [270, 320],
    ]) {
      coverPanes(x, y, 10, 57);
      for (let j = 0; j < 4; j++) rememberPane(x + 3, y + 5 + j * 13, 4, 8, true);
      rect(x, y, 10, 57, '#ff7177', 2);
      for (let j = 0; j < 4; j++) rect(x + 3, y + 5 + j * 13, 4, 8, '#ffdfaa');
      glow(x + 6, y + 26, 45, '#ff795460');
    }
    rect(0, 370, 1000, 86, grad(370, 451, '#ffb98400', tone('#b8c5d2', '#eb919b', '#5559a4')));
    for (let x = -40; x < 1100; x += 118) {
      poly(near, x, 393, x + 52, 393, x + 34, 416, x + 34, 453, x + 19, 453, x + 19, 416);
      for (let j = 0; j < 4; j++) line(near, 2, x + j * 30, 393, x + j * 30 + 15, 407, x + j * 30 + 30, 393);
    }
    rect(0, 390, 1000, 7, near);
    rect(0, 390, 1000, 1.5, '#ffc586');
    rect(0, 405, 1000, 3, near);
    rect(0, 425, 1000, 40, mid);
    for (let x = 0; x < 1000; x += 12) {
      const c = pick(['#ffa982', '#583961', '#fec171', '#ffd48a']);
      rect(x, 432, 6, 6, c);
      if (x > 75 && x < 930) rememberPane(x, 432, 6, 6, c !== '#583961');
    }
    rect(0, 445, 1000, 24, near);
    rect(0, 444, 1000, 4, '#a47382');
    line(near, 3, 0, 419, 1000, 419);
    for (let x = 8; x < 1000; x += 66) rect(x, 418, 4, 28, near);
    for (const x of [0, 930]) {
      rect(x, 385, 75, 60, near, 4);
      for (let i = 0; i < 6; i++) rect(x + 6, 391 + i * 7, 62, 3, '#695784');
    }
    cachePass('mid');
    floorArt('sand');
    groundShadow();
  }

  function arena() {
    sky(653, 208, 46, ['#396ccc', '#558ce8', '#bfeaff']);
    // One soft mass (#2942): close, quiet tones in the stands and nothing bright in front of them, so that the ball and the players lead.
    const frame = tone('#4a5486', '#5b3f6d', '#1b1842'),
      stand = tone(['#56619a', '#6d74a4'], ['#6d4c7c', '#875f86'], ['#221f4e', '#2f2c60']),
      people = tone(
        ['#737eae', '#6a75a7', '#7f86b1', '#8a89ae', '#646f9f', '#9693ae'],
        ['#8f688f', '#83608a', '#9b7192', '#a67b93', '#7a5883', '#b38995'],
        ['#3d3c72', '#36366a', '#464379', '#3f447a', '#32315f', '#565080']
      );
    // The masts stand behind the stands in the haze. By day the lamps are off.
    if (midRise)
      for (const s of [-1, 1])
        local(
          s < 0 ? 1000 : 0,
          0,
          s,
          () => {
            // The rear wall and the strut that carry the roof.
            path('M-4 40H40 Q30 160 46 300H-4Z', frame);
            path('M38 236 L150 46 L170 42 L46 262Z', frame);
            line(tone('#5d68a0', '#7a5480', '#2a2758'), 3, 38, 60, 40, 290);
          },
          0,
          1
        );
    const mast = tone('#6f86c4', '#8a5a8f', '#2b2860');
    const mastY = (x: number) => (x === 60 || x === 940 ? 90 : 173);
    for (const x of [60, 229, 771, 940]) {
      local(x, mastY(x), 0.84, () => {
        for (let j = 0; j < 8; j++) {
          line(mast, 2, -12, j * 24, 12, j * 24 + 24, -12, j * 24 + 24);
          line(mast, 2, 12, j * 24, -12, j * 24 + 24);
        }
        for (const i of [-1, 1]) line(mast, 4, i * 12, 0, i * 12, 192);
        local(
          0,
          0,
          1,
          () => {
            rect(-55, -27, 110, 54, mast, 7);
            for (let i = -3; i <= 3; i++) for (let j = -1; j <= 1; j++) dot(i * 14, j * 14, 5.2, tone('#a9bde6', '#f3dcd2', '#dfe9ff'));
          },
          x < 500 ? 0.14 : -0.14
        );
      });
    }
    for (let i = 0; i < 2; i++) {
      const y = i ? 366 : 288;
      ctx.beginPath();
      ctx.moveTo(0, y - 54);
      ctx.quadraticCurveTo(500, y + 54, 1000, y - 54);
      ctx.lineTo(1000, 465);
      ctx.lineTo(0, 465);
      paint(grad(y - 50, y + 94, ...stand));
      for (let j = 0; j < 9; j++)
        for (let x = 0; x < 1000; x += 10) {
          if ((x + 15) % 145 < 13) continue;
          const yy = y + j * 9 - (500 - x) ** 2 * 0.000216 + range(-3, 3);
          dot(x + range(-2, 2), yy, range(3.4, 5.2), pick(people));
        }
      const edge = i ? 448 : 356;
      for (const [dy, col, w] of [
        [0, frame, 19],
        [0, tone('#5d68a0', '#7a5480', '#2a2758'), 9],
        [-7, tone('#a9b3d6', '#c79aa6', '#5a5890'), 1.4],
      ] as const) {
        const cy = edge + dy;
        ctx.beginPath();
        ctx.moveTo(0, cy - 54);
        ctx.quadraticCurveTo(500, cy + 54, 1000, cy - 54);
        paint(null, col, w);
      }
    }
    // The light of the lamps falls over the stands.
    if (light)
      for (const x of [60, 229, 771, 940]) {
        const y = mastY(x);
        glow(x, y, 92, tone('', '#ffe3cf50', '#bcd2ff66'));
        poly(tone('', '#ffe9da0d', '#c6dcff12'), x - 40, y, x + 40, y, x < 500 ? 605 : 530, 464, x < 500 ? 302 : 283, 464);
      }
    const roofEdge = tone('#7884b8', '#9a6a94', '#3b3870');
    for (const s of [-1, 1])
      local(
        s < 0 ? 1000 : 0,
        0,
        s,
        () => {
          if (midRise) {
            // A tall screen shows the whole roof: a slab that comes in from the side, seen from below.
            path('M-4 -74 L322 -24 L334 -4 Q255 43 -4 96Z', tone('#56619a', '#6d4c7c', '#262354'));
            for (let i = 0; i < 6; i++) line(frame, 4, 8 + i * 52, -46 + i * 7.6, 20 + i * 50, 88 - i * i * 1.3 - i * 9);
            path('M-4 -74 L322 -24 L334 -4 L-4 -48Z', frame);
            path('M-4 -74 L322 -24 L334 -4', null, roofEdge, 4);
          } else path('M0 0H330 Q255 43 0 96Z', frame);
          path('M0 69 Q163 44 322 3', null, roofEdge, 5);
          for (let i = 0; i < 5; i++) {
            const x = 18 + i * 39,
              y = 82 - i * 9;
            poly(i % 2 ? tone('#b9b3bd', '#c9a29c', '#5b5680') : tone('#8ea3d6', '#a5789f', '#474a86'), x, y + 13, x + 19, y + 9, x + 11, y + 40);
          }
        },
        0,
        1
      );
    rect(0, 433, 1000, 34, frame);
    rect(0, 435, 1000, 2, roofEdge);
    rect(0, 310, 1000, 154, grad(310, 464, '#24214c00', '#24214c60'));
    for (let x = 0; x < 1100; x += 152) {
      rect(x, 442, 148, 19, x % 304 ? tone('#4d629c', '#6d4b7b', '#26275a') : tone('#66729f', '#835a80', '#343163'), 2);
      ctx.fillStyle = tone('#d5dcf0', '#ecccd0', '#9a9cc9');
      ctx.font = LABEL_FONT(13);
      ctx.textAlign = 'center';
      ctx.fillText('WOBBLE BEACH', x + 74, 458);
    }
    cachePass('mid');
    floorArt('sand');
    rect(0, 465, 1000, 135, grad(465, 600, '#ffdf7940', '#ffe49c55'));
    for (const x of [260, 740]) oval(x, 483, 220, 18, '#fff7c337');
    for (let x = 0; x < 1000; x += 20) rect(x, 466, 10, 1.6, '#ffeeb1');
  }

  function blade(x: number, y: number, len: number, w: number, angle: number, col: Paint, shade: string) {
    local(
      x,
      y,
      1,
      () => {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(-w * 0.8, -len * 0.24, -w, -len * 0.63, 0, -len);
        ctx.bezierCurveTo(w, -len * 0.7, w * 0.6, -len * 0.32, 0, 0);
        paint(col);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(-w * 0.8, -len * 0.24, -w, -len * 0.63, 0, -len);
        ctx.quadraticCurveTo(-w * 0.26, -len * 0.53, 0, 0);
        paint(shade);
      },
      angle
    );
  }
  function fronds(x: number, y: number, k: number) {
    for (let i = 0; i < 13; i++) {
      const a = range(-1.6, 1.6),
        h = range(42, 122) * k;
      blade(x, y, h, h * 0.22, a, pick(moonlit(['#14856a', '#096a59', '#269451'], ['#174060', '#10294a', '#1a4461'])), pick(moonlit(['#124c49', '#0d6547'], ['#111a38', '#10213f'])));
    }
    for (let i = 0; i < 8; i++) {
      const h = range(29, 82) * k;
      blade(x, y, h, h * 0.21, range(-1.6, 1.6), pick(moonlit(['#b2d246', '#64b638', '#41b962'], ['#4793a8', '#2b7387', '#26737c'])), moonlit('#209456', '#1a4a66'));
    }
    for (let j = 0; j < 3; j++) {
      const cx = x + range(-48, 48) * k,
        cy = y - range(15, 48) * k;
      for (let i = 0; i < 5; i++)
        oval(cx + cos((i * TAU) / 5) * 7 * k, cy + sin((i * TAU) / 5) * 7 * k, 8 * k, 4 * k, moonlit('#fb6152', '#8f4a7c'), (i * TAU) / 5);
      dot(cx, cy, 4 * k, moonlit('#ffd64a', '#d3a98a'));
    }
  }
  function ridge(x: number, y: number, w: number, b: number, col: Paint) {
    ctx.beginPath();
    ctx.moveTo(x - w, b);
    ctx.bezierCurveTo(x - w * 0.66, b - 74, x - w * 0.63, y - 2, x, y);
    ctx.bezierCurveTo(x + w * 0.6, y + 3, x + w * 0.63, b - 80, x + w, b);
    paint(col);
  }
  /**
   * The top of a jungle tree, which only a tall screen shows. The leaves at the `back` stand out of the crown,
   * those at the front lie over its round shapes in rows, from the upper edge down, and lean outwards at the end of the crown.
   */
  function crownLeaves(back: boolean) {
    const before = seed,
      greens = moonlit(['#0d5647', '#16844b', '#1f9855', '#0f6a49'], ['#10294a', '#1a4461', '#24607a', '#16365a']);
    for (let row = 0; row < (back ? 1 : 5); row++)
      for (let i = 0; i < (back ? 64 : 36); i++) {
        const x = back ? -30 + i * 6.2 : -36 + i * 12.4 + range(-6, 6),
          y = back ? 26 - x * 0.28 : -48 + row * 31 - Math.min(x, 300) * 0.24 + range(-8, 8),
          lean = (x - 165) / 230 + range(-0.5, 0.5) + (back ? 0 : row * 0.16 * Math.sign(x - 120) + (x > 290 ? 0.5 + row * 0.22 : 0));
        blade(x, y, back ? range(84, 122) : range(56, 86) * (x > 310 ? 0.9 : 1), range(24, back ? 44 : 38), lean, pick(greens), moonlit('#0c604a', '#0f2242'));
      }
    seed = before;
  }
  function jungle() {
    sky(612, 177, 45, ['#0d99ca', '#63dfe1', '#fffaa6']);
    for (let k = 0; k < 2; k++)
      for (let x = -90; x < 1180; x += 140) {
        const y = range(185, 270) + k * 87 - abs(500 - x) * 0.18;
        ridge(x, y, range(146, 240), 450, k ? moonlit('#3ea591', '#47599c') : moonlit('#6dc5ae', '#6a6db0'));
      }
    glow(508, 291, 265, moonlit('#fffbc692', '#b9c2ff3d'));
    // Mossy shelves and waterfall.
    for (const [x, y, w] of [
      [-60, 172, 212],
      [67, 236, 206],
      [184, 292, 130],
      [701, 210, 210],
      [868, 127, 208],
      [645, 341, 201],
    ]) {
      rect(x, y, w, 451 - y, grad(y, 440, ...moonlit(['#2c7665', '#398a80', '#6bc2a5'], ['#23406f', '#2f5486', '#4a78a6'])), 20);
      for (let i = 0; i < 14; i++) {
        const xx = x + range(3, w - 15);
        rect(xx, y + 6, range(6, 23), range(32, 148), moonlit('#114e5029', '#0f1f4738'), 4);
        dot(xx, y, range(12, 31), pick(moonlit(['#358f53', '#61b643', '#2a9761'], ['#2a5a80', '#3b7694', '#25507a'])));
      }
      for (let i = 0; i < 9; i++) rect(x + rand() * w, y - 8, range(6, 13), range(19, 77), moonlit('#308a4f', '#264f79'), 6);
    }
    for (const [x, y, w] of [
      [742, 202, 73],
      [818, 202, 16],
      [672, 341, 34],
      [231, 286, 23],
    ]) {
      poly(grad(y, 440, ...moonlit(['#f1ffff', '#82dfea', '#eefdf6'], ['#d3e0fb', '#7fa3dc', '#c0d2f6'])), x, y, x + w, y, x + w + 14, 440, x - 13, 440);
      for (let j = 0; j < 14; j++) {
        const xx = x + rand() * w;
        rect(xx, y + range(0, 30), range(2, 7), range(48, 180), moonlit('#ffffff65', '#eaf1ff50'), 3);
      }
      for (let j = 0; j < 19; j++) dot(x + range(-22, w + 30), range(416, 434), range(6, 25), moonlit('#e1fff4a8', '#c9dbff70'));
      glow(x + w * 0.5, 414, 95, moonlit('#edffeeaf', '#c4d6ff70'));
    }
    for (let x = 0; x < 1000; x += 13) {
      if (x > 641 && x < 857) continue;
      const r = range(11, 28),
        y = 409 - rand() * 34;
      dot(x, y, r, pick(moonlit(['#339170', '#12785d', '#248568'], ['#234a78', '#1c3d68', '#1f4470'])));
      dot(x, y + 21, r + 6, moonlit('#146959', '#193762'));
    }
    for (const x of [198, 363, 584]) {
      const dx = -sunlight().sx * 140;
      const beam = light === 2 ? '#9eaaff17' : '#fffdd72b',
        up = rise / 430;
      poly(rise ? grad(-rise, 0, beam.slice(0, 7) + '00', beam) : beam, x - dx * up, -rise, x + 60 - (dx + 92) * up, -rise, x + dx + 152, 430, x + dx, 430);
    }
    water(424, ['#36a995', '#48d4bc', '#7cdec1']);
    floorArt('sand');
    if (light === 2) rect(0, 465, 1000, 135, '#2b2f7a59');
    shoreline();
    groundShadow();
    for (const flip of [1, -1])
      local(
        flip < 0 ? 1000 : 0,
        0,
        flip,
        () => {
          path('M-42 479 Q81 324 -23 77 L-42 -15 L105 -9 Q47 179 81 265 L132 209 Q118 253 77 310 Q60 407 125 481Z', moonlit('#214544', '#131c3c'));
          path('M16 470 Q102 354 41 145 Q138 363 16 470', moonlit('#386251', '#3f5f95'));
          for (let i = 0; i < 7; i++) {
            const x = range(68, 302),
              y = range(78, 267) - x * 0.18;
            ctx.beginPath();
            ctx.moveTo(x, -12);
            ctx.quadraticCurveTo(x - 15, y * 0.65, x, y);
            paint(null, moonlit('#1b6453', '#122446'), range(2, 5));
            for (let j = 0; j < 4; j++) blade(x - 2, y - j * 26, range(20, 41), 11, 2 + (j % 2) * 2, moonlit('#349050', '#1f5372'), moonlit('#136349', '#10294a'));
          }
          path('M22 29 Q123 352 256 17 M131 -5 Q220 193 338 -13', null, moonlit('#135347', '#0f1d3b'), 5);
          if (rise) crownLeaves(true);
          for (let i = 0; i < 32; i++) {
            const x = range(-40, 367),
              y = 97 - x * 0.28;
            dot(x, y - 42, range(42, 93), pick(moonlit(['#075948', '#113f40', '#087150'], ['#0e1f3e', '#0f1733', '#10264a'])));
          }
          if (rise) crownLeaves(false);
          for (let i = 0; i < 22; i++) {
            const x = range(0, 340);
            blade(x, 62 - x * 0.26, range(50, 152), range(20, 43), range(1.63, 3.54), pick(moonlit(['#0d5647', '#16844b', '#1f9855'], ['#10294a', '#1a4461', '#24607a'])), moonlit('#0c604a', '#0f2242'));
          }
          fronds(27, 461, 1.5);
          fronds(134, 473, 0.87);
          fronds(-7, 583, 1.35);
        },
        0,
        1
      );
    if (light === 1) tint('#bd485444');
  }

  function mountain(x: number, y: number, w: number, h: number, base: string, snowcap = true) {
    local(x, y, 1, () => {
      poly(
        base,
        -w,
        h,
        -w * 0.61,
        h * 0.5,
        -w * 0.51,
        h * 0.47,
        -w * 0.23,
        h * 0.19,
        -w * 0.18,
        h * 0.19,
        0,
        0,
        w * 0.31,
        h * 0.29,
        w * 0.38,
        h * 0.3,
        w * 0.68,
        h * 0.7,
        w * 0.74,
        h * 0.67,
        w,
        h
      );
      const east = sunlight().sx > 0;
      if (east)
        poly(
          '#2735753b',
          0,
          0,
          -w * 0.18,
          h * 0.19,
          -w * 0.23,
          h * 0.19,
          -w * 0.51,
          h * 0.47,
          -w * 0.61,
          h * 0.5,
          -w,
          h,
          -w * 0.13,
          h,
          w * 0.14,
          h * 0.65,
          -w * 0.11,
          h * 0.52,
          w * 0.05,
          h * 0.34,
          -w * 0.12,
          h * 0.3
        );
      else
        poly(
          '#2735753b',
          0,
          0,
          w * 0.31,
          h * 0.29,
          w * 0.38,
          h * 0.3,
          w * 0.68,
          h * 0.7,
          w * 0.74,
          h * 0.67,
          w,
          h,
          -w * 0.13,
          h,
          w * 0.14,
          h * 0.65,
          -w * 0.11,
          h * 0.52,
          w * 0.05,
          h * 0.34,
          -w * 0.12,
          h * 0.3
        );
      if (!snowcap) return;
      const snow = tone('#f9fdff', '#fff3de', '#c5dcff');
      poly(
        snow,
        -w * 0.6,
        h * 0.5,
        -w * 0.51,
        h * 0.47,
        -w * 0.23,
        h * 0.19,
        -w * 0.18,
        h * 0.19,
        0,
        0,
        w * 0.31,
        h * 0.29,
        w * 0.38,
        h * 0.3,
        w * 0.57,
        h * 0.57,
        w * 0.32,
        h * 0.41,
        w * 0.34,
        h * 0.49,
        w * 0.18,
        h * 0.37,
        w * 0.22,
        h * 0.62,
        w * 0.01,
        h * 0.39,
        -w * 0.16,
        h * 0.51,
        -w * 0.11,
        h * 0.35,
        -w * 0.31,
        h * 0.48,
        -w * 0.27,
        h * 0.38
      );
      if (east)
        poly(
          '#697cc565',
          0,
          0,
          -w * 0.18,
          h * 0.19,
          -w * 0.23,
          h * 0.19,
          -w * 0.51,
          h * 0.47,
          -w * 0.6,
          h * 0.5,
          -w * 0.27,
          h * 0.38,
          -w * 0.31,
          h * 0.48,
          -w * 0.11,
          h * 0.35,
          -w * 0.16,
          h * 0.51,
          w * 0.02,
          h * 0.24,
          -w * 0.07,
          h * 0.3
        );
      else
        poly(
          '#697cc565',
          0,
          0,
          w * 0.31,
          h * 0.29,
          w * 0.38,
          h * 0.3,
          w * 0.57,
          h * 0.57,
          w * 0.32,
          h * 0.41,
          w * 0.34,
          h * 0.49,
          w * 0.18,
          h * 0.37,
          w * 0.22,
          h * 0.62,
          w * 0.01,
          h * 0.39,
          -w * 0.16,
          h * 0.51,
          w * 0.02,
          h * 0.24,
          -w * 0.07,
          h * 0.3
        );
      poly(snow, -w * 0.14, h * 0.57, -w * 0.42, h * 0.79, -w * 0.28, h * 0.61);
      poly(snow, -w * 0.48, h * 0.53, -w * 0.4, h * 0.5, -w * 0.7, h * 0.72);
    });
  }
  function pine(x: number, y: number, h: number, col: Paint, frost = false) {
    rect(x - h * 0.03, y - h * 0.7, h * 0.06, h * 0.75, '#344861');
    for (let i = 0; i < 4; i++) {
      const w = h * (0.24 - 0.035 * i),
        cy = y - h * (0.06 + i * 0.2),
        top = cy - h * 0.35;
      poly(col, x - w, cy, x, top, x + w, cy, x, cy - h * 0.05);
      if (frost)
        poly(
          tone('#f1faff', '#fff0e2', '#b0c9fa'),
          x - w * 0.88,
          cy - h * 0.04,
          x,
          top - h * 0.04,
          x + w * 0.64,
          cy - h * 0.11,
          x + w * 0.21,
          cy - h * 0.17,
          x,
          cy - h * 0.08,
          x - w * 0.23,
          cy - h * 0.14
        );
    }
  }
  function snow() {
    sky(620, 179, 51, ['#206fcb', '#71cdfb', '#ffe9cf']);
    if (light === 2)
      for (let i = 0; i < 36; i++) {
        ctx.beginPath();
        ctx.moveTo(0, 148 + i * 1.6);
        ctx.bezierCurveTo(340, -178 + i * 1.8, 540, 313 + i * 0.5, 1000, -22 + i);
        paint(null, '#4fffd710', 4);
      }
    for (const [x, y, w] of [
      [52, 156, 280],
      [337, 192, 248],
      [537, 237, 251],
      [901, 161, 290],
      [754, 112, 274],
      [216, 121, 254],
    ]) {
      mountain(x, y, w, 435 - y, tone('#8db6df', '#be92b9', '#525fa3'));
    }
    rect(0, 280, 1000, 154, grad(280, 434, '#edfaff00', '#dfedffbb'));
    for (let k = 0; k < 2; k++) {
      const col = k ? tone('#336592', '#7c568f', '#21356d') : tone('#6596bd', '#ad82a6', '#46548c');
      for (let x = -18; x < 1030; x += range(6, 18)) {
        const y = 425 + k * 35 - (x - 525) ** 2 * 0.00031;
        pine(x, y, range(38, 97), col);
      }
      ctx.beginPath();
      ctx.moveTo(-20, 324 + k * 51);
      ctx.quadraticCurveTo(500, 484 + k * 46, 1030, 317 + k * 47);
      ctx.lineTo(1020, 469);
      ctx.lineTo(0, 469);
      paint(tone('#deefff', '#f3d9ee', '#92a9dc'));
    }
    // Chalet and a cable on a shallow catenary.
    for (const x of [118, 781]) {
      rect(x, 383, 95, 60, '#a24e41');
      poly('#753348', x - 11, 388, x + 48, 341, x + 106, 388);
      line('#fff7ed', 10, x - 14, 386, x + 48, 340, x + 110, 386);
      for (let i = 0; i < 4; i++) {
        rememberPane(x + 9 + 21 * i, 395, 12, 16, true);
        rect(x + 9 + 21 * i, 395, 12, 16, '#ffde87', 2);
      }
    }
    path('M-10 223 Q475 203 1010 42', null, '#29385a', 2.2);
    for (const [x, h] of [
      [44, 168],
      [101, 126],
      [945, 178],
      [870, 89],
      [243, 60],
      [754, 57],
      [975, 247],
      [12, 297],
    ])
      pine(x, 461, h, tone('#1f5174', '#563a6e', '#142853'), true);
    path('M-5 399 Q133 452 351 438 T732 435 Q922 443 1010 399 V469 H-5Z', tone('#edfaff', '#fff2ef', '#bfd0f1'));
    cachePass('mid');
    floorArt('snow');
    groundShadow();
    for (const x of [8, 988]) pine(x, 531, 148, '#28416c', true);
    for (let i = 0; i < 132; i++) dot(rand() * 1000, rand() * 447, range(0.5, 2.4), '#ffffff99');
  }

  function mesa(x: number, y: number, w: number, b: number, col: Paint) {
    local(x, y, 1, () => {
      const h = b - y;
      poly(
        col,
        0,
        h,
        -w * 0.16,
        h,
        -w * 0.09,
        h * 0.85,
        0,
        h * 0.77,
        w * 0.08,
        h * 0.2,
        w * 0.13,
        h * 0.2,
        w * 0.17,
        5,
        w * 0.38,
        0,
        w * 0.51,
        4,
        w * 0.74,
        3,
        w * 0.76,
        h * 0.09,
        w * 0.84,
        h * 0.12,
        w * 0.89,
        h * 0.66,
        w * 0.98,
        h * 0.75,
        w * 1.14,
        h
      );
      if (sunlight().sx > 0)
        poly(
          '#541d543d',
          w * 0.47,
          3,
          w * 0.38,
          0,
          w * 0.17,
          5,
          w * 0.13,
          h * 0.2,
          w * 0.08,
          h * 0.2,
          0,
          h * 0.77,
          -w * 0.09,
          h * 0.85,
          -w * 0.16,
          h,
          w * 0.66,
          h,
          w * 0.47,
          h * 0.74,
          w * 0.54,
          h * 0.42,
          w * 0.45,
          h * 0.44
        );
      else
        poly(
          '#541d543d',
          w * 0.47,
          3,
          w * 0.74,
          3,
          w * 0.76,
          h * 0.09,
          w * 0.84,
          h * 0.12,
          w * 0.89,
          h * 0.66,
          w * 0.98,
          h * 0.75,
          w * 1.14,
          h,
          w * 0.66,
          h,
          w * 0.47,
          h * 0.74,
          w * 0.54,
          h * 0.42,
          w * 0.45,
          h * 0.44
        );
      for (let i = 0; i < 20; i++) {
        const xx = range(0.18, 0.72) * w;
        rect(xx, range(4, h * 0.3), range(1, w * 0.083), range(h * 0.14, h * 0.6), pick(['#7f324b22', '#ffce7e24', '#ffc56739']), 2);
      }
      for (let i = 0; i < 7; i++) {
        const yy = range(0.24, 0.88) * h;
        poly('#721c462b', w * 0.09, yy, w * 0.84, yy - 5, w * 0.86, yy + 4, w * 0.09, yy + 6);
      }
      if (sunlight().sx > 0)
        poly(
          '#ffdc934f',
          w * 0.74,
          3,
          w * 0.76,
          h * 0.09,
          w * 0.84,
          h * 0.12,
          w * 0.89,
          h * 0.66,
          w * 0.98,
          h * 0.75,
          w * 1.14,
          h,
          w * 0.87,
          h * 0.74,
          w * 0.76,
          h * 0.19,
          w * 0.66,
          h * 0.12
        );
      else
        poly(
          '#ffdc934f',
          0,
          h * 0.77,
          w * 0.08,
          h * 0.2,
          w * 0.13,
          h * 0.2,
          w * 0.17,
          5,
          w * 0.38,
          0,
          w * 0.21,
          15,
          w * 0.18,
          h * 0.31,
          w * 0.12,
          h * 0.31,
          w * 0.1,
          h * 0.64
        );
    });
  }
  function canyon() {
    sky(652, 216, 74, ['#187dc9', '#87d5ea', '#ffe99b']);
    const c = tone('#d55d37', '#b74e42', '#734574'),
      d = tone('#9d3e37', '#843849', '#402655');
    for (const [x, y, w] of [
      [55, 165, 208],
      [227, 287, 100],
      [373, 287, 100],
      [520, 338, 95],
      [682, 230, 110],
      [846, 152, 145],
    ]) {
      mesa(x, y, w, 449, tone('#ef9a5d', '#ec8358', '#88528a'));
    }
    rect(0, 296, 1000, 158, grad(296, 451, '#ffde9000', tone('#ffe8a6', '#ffb46f', '#d58399')));
    mesa(-112, 83, 271, 469, d);
    mesa(115, 177, 142, 469, c);
    mesa(98, 138, 84, 451, c);
    mesa(734, 199, 153, 460, c);
    mesa(862, 101, 219, 467, d);
    path('M0 335 Q180 411 288 397 T621 411 Q903 421 1000 306 V466 H0Z', tone('#ef9964', '#d97150', '#7b4a75'));
    path('M0 366 Q205 411 321 433 Q751 472 1000 342 V471 H0Z', c);
    if (collecting?.panes) cachePass('basin');
    else desertPlants.forEach(desertCactus);
    for (let i = 0; i < 86; i++) {
      const x = rand() * 1000;
      oval(x, 465, range(4, 26), range(3, 10), pick([d, c, '#8e454e']));
    }
    floorArt('clay');
    groundShadow();
    for (const s of [-1, 1])
      local(
        s < 0 ? 1000 : 0,
        0,
        s,
        () => {
          poly(d, 0, 520, 68, 528, 133, 600, 0, 600);
          poly(c, 0, 520, 22, 499, 71, 515, 93, 546, 4, 535);
          for (let i = 0; i < 23; i++) blade(18, 572, range(26, 88), 6, range(-1.6, 1.4), '#db902d', '#9e4836');
        },
        0,
        1
      );
  }

  // The pagodas light up from dusk to dawn.
  const lampsLit = daytime !== 'noon' && daytime !== 'afternoon';
  function pagoda(x: number, y: number, s: number) {
    local(x, y, s, () => {
      const beam = tone('#99474a', '#874053', '#482345'),
        roof = tone('#343755', '#452654', '#231c47'),
        pane = lampsLit ? '#ffac54' : '#3a4663';
      for (let k = 0; k < 4; k++) {
        const w = 74 - 10 * k,
          base = -k * 45;
        rect(-w * 0.86, base - 48, w * 1.72, 49, beam);
        rect(-w * 0.72, base - 30, w * 1.44, 20, pane);
        for (let j = -4; j <= 4; j++) rect((j * w) / 6 - 2, base - 31, 4, 22, beam);
        line(roof, 5, -w, base - 3, w, base - 3);
        line('#e67252', 2, -w, base - 16, w, base - 16);
        for (const i of [-1, 1]) rect(i * w, base - 19, 2, 18, '#d64c4c');
        local(0, base - 39, w / 66, () => {
          path('M-97 -15 Q-53 -4 0 -49 Q48 -5 97 -15 L82 1 Q0 11 -83 1Z', roof);
          path('M-97 -15 Q-53 -4 0 -49 Q48 -5 97 -15', null, '#f08955', 3);
          for (const i of [-1, 1]) {
            dot(i * 76, 9, 5, lampsLit ? '#ff8042' : '#c9573f');
            if (lampsLit) glow(i * 76, 9, 15, '#ff8324a1');
          }
        });
      }
      line(roof, 4, 0, -202, 0, -258);
      for (let i = 0; i < 4; i++) dot(0, -222 - i * 8, 6 - i, roof);
    });
  }
  function paper(x: number, y: number, s: number) {
    local(x, y, s, () => {
      glow(0, 1, 48, '#ff8032a1');
      rect(-13, -18, 26, 37, grad(-18, 20, '#ff6348', '#ffad38', '#fff5a8'), 7, '#c44939', 1);
      line('#ffdb78', 1, -7, -13, -5, 13);
      rect(-10, 16, 20, 3, '#9b3931', 2);
      oval(0, 14, 4, 6, '#ffef9d');
      glow(0, 14, 14, '#fff797ce');
    });
  }
  /** One round tuft of the blossom trees: dark in its lower half, light where the sky meets it, never higher than `limit`. */
  function blossoms(x: number, y: number, size: number, limit: number) {
    for (let i = 0; i < 38; i++) {
      const a = rand() * TAU,
        d = sqrt(rand()) * size * 0.78,
        r = range(0.14, 0.42) * size,
        up = sin(a) * d < size * range(-0.3, 0.3);
      dot(x + cos(a) * d, Math.max(limit + r, y + sin(a) * d), r, pick(up ? ['#ed5576', '#f07389', '#bd3861', '#f58ba0'] : ['#912857', '#7a2c5c', '#bd3861']));
    }
  }
  function lake() {
    sky(665, 202, 53, ['#78aade', '#a4e7ec', '#f5e1c4']);
    for (let k = 0; k < 2; k++)
      for (let x = -50; x < 1200; x += 193) {
        const y = range(151, 252) + k * 74 - (500 - x) ** 2 * 0.000264;
        ridge(x, y, range(230, 392), 402, k ? tone('#6ca9a8', '#8e5a89', '#433e86') : tone('#91bcce', '#b47099', '#65589f'));
      }
    for (const [x, y, w] of [
      [147, 374, 1.04],
      [282, 382, 0.5],
      [864, 380, 0.69],
      [790, 379, 0.4],
    ])
      pagoda(x, y, w);
    for (let i = 0; i < 96; i++) {
      const x = rand() * 1000;
      pine(x, 383, range(14, 86), tone('#3a586d', '#653469', '#1d2356'));
    }
    water(381, ['#4a95c0', '#6cc1cf', '#b0e3c9']);
    for (const x of [115, 157, 251, 676, 799, 879]) {
      for (let i = 0; i < 33; i++) oval(x + range(-28, 28), range(385, 462), range(2, 18), range(0.4, 1.35), lampsLit ? '#ffc980a1' : '#99474a55');
    }
    for (const flip of [1, -1])
      local(
        flip < 0 ? 1000 : 0,
        0,
        flip,
        () => {
          path('M-14 208 Q60 60 308 29 Q140 68 -5 222Z', '#412344');
          const lanterns = [
            [60, 204],
            [163, 124],
            [277, 76],
          ];
          for (const [x, y] of lanterns) line(ink, 2, x, 40, x, y);
          // A tall screen shows more of the tree. The lower part keeps clear of the top edge, so that a wide screen shows a whole crown too.
          if (rise) for (const [x, y, size] of [[-12, -18, 74], [66, -40, 72], [146, -22, 62], [216, 4, 44]]) blossoms(x, y, size, -Infinity);
          for (const [x, y, size] of [[4, 78, 66], [84, 66, 60], [160, 56, 50], [226, 48, 40], [282, 42, 31], [328, 38, 20]]) blossoms(x, y, size, 7);
          for (const [x, y] of lanterns) paper(x, y, x > 200 ? 0.76 : 1.04);
          for (let i = 0; i < 44; i++) oval(range(0, 320), range(54, 380), range(2, 5), 1.6, '#ffa0b2b9', range(-1, 1));
        },
        0,
        1
      );
    floorArt('wood');
    groundShadow();
    for (let x = 14; x < 1000; x += 97) rect(x, 453, 9, 12, '#632d41', 1);
    rect(0, 449, 1000, 7, '#a33942');
    rect(0, 449, 1000, 2, '#ff9b63');
  }

  function moon() {
    rect(0, -top, 1000, 470 + top, grad(0, 485, '#060931', '#171447', tone('#424b8d', '#8c436a', '#392875')));
    skyAbove(389);
    for (let i = 0; i < 45; i++) glow(rand() * 1000, 200 + sin(i) * 184, range(32, 159), pick(['#1a78ff13', '#8148ff16', '#8b51f11a']));
    stars(389);
    local(732, 165, 1, () => {
      roundSkyObject(0);
      glow(0, 0, 206, '#559eff91');
      dot(0, 0, 105, '#a8feff');
      dot(0, 0, 103, grad(-101, 101, '#63dcfe', '#257ae1', '#2232ab'));
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, 103, 0, TAU);
      ctx.clip();
      path(
        'M-97 -69 L-57 -106 L12 -80 L24 -56 L49 -58 L21 -29 L-8 -30 L-27 -12 L-12 8 L-28 1 L-47 -25 L-90 -42Z M-13 9 L10 7 L27 15 L44 21 L35 45 L3 80 L0 68 L7 40 L-6 28Z M75 -63 L93 -77 L125 -20 L76 21 L54 2 L63 -25 L86 -30Z',
        '#4fd6ac'
      );
      for (let i = 0; i < 23; i++) {
        const y = range(-92, 95),
          x = range(-103, 94);
        const w = range(8, 42),
          h = range(1, 5);
        if (!collecting) oval(x, y, w, h, '#d3ffffa6', x * 0.002);
      }
      cachePass('sky');
      if (sunlight().sx > 0) ctx.scale(-1, 1);
      const shade = ctx.createRadialGradient(-39, -42, 14, -38, -41, 153);
      shade.addColorStop(0, '#ffffff0d');
      shade.addColorStop(0.67, '#17096515');
      shade.addColorStop(1, '#0e124ad9');
      rect(-106, -106, 212, 212, shade);
      path('M41 -98 Q147 40 -56 99 Q96 102 131 15 L118 -94Z', '#100d5299');
      ctx.restore();
    });
    glow([673, 741, 683, 253, 710, 325][timeId], [85, 284, 141, 279, 183, 126][timeId], 172, tone('#fffbcdca', '#f78e5191', '#7151d74d'));
    for (let i = 0; i < 2; i++) {
      const col = i ? tone('#827caa', '#8f6394', '#47457a') : tone('#a29ecb', '#c18196', '#6864ad');
      const pts = [-20, 482];
      for (let x = -20; x < 1061; x += 28) pts.push(x, range(320, 371) + i * 54 - abs(x - 500) * 0.15 + 36 * sin(x * 0.02));
      poly(col, ...pts, 1080, 472);
    }
    for (const [x, y, w] of [
      [145, 430, 92],
      [241, 444, 47],
      [842, 430, 51],
    ]) {
      local(x, y, w / 90, () => {
        dot(0, 0, 90, '#606391');
        path('M-90 0 A90 90 0 0 1 90 0Z', grad(-90, 0, '#b4d7ee', '#6671bb'));
        for (const i of [-1, 0, 1]) path(`M0 -90 Q${i * 61} -74 ${i * 62} 0`, null, '#3e457d', 3);
        rect(-86, -35, 172, 18, '#323760', 6);
        for (let i = 0; i < 10; i++) rect(-78 + i * 16, -31, 10, 9, '#73f8fc', 2);
        line('#cccfe3', 4, 0, -94, 0, -127);
        dot(0, -128, 5, '#ff746f');
        glow(0, -128, 17, '#ff5778e4');
      });
    }
    local(908, 294, 1, () => {
      poly('#9793c8', -24, 146, -8, -3, 6, 0, 25, 146);
      local(
        0,
        0,
        1,
        () => {
          path('M-61 -24 Q0 57 61 -24Z', '#d4cef2');
          oval(0, -24, 61, 15, '#686d9f');
          line('#c9b8e4', 3, -36, -20, 0, -70, 38, -21);
          dot(0, -70, 5, '#fff5ab');
        },
        -0.59
      );
    });
    path('M0 416 Q213 404 395 446 T1020 394 L1010 466 H0Z', tone('#bfbcd9', '#d099af', '#8989ba'));
    for (let i = 0; i < 23; i++) {
      const x = rand() * 1000,
        r = range(3, 20);
      oval(x, range(443, 464), r, r * 0.28, '#36306655');
    }
    cachePass('mid');
    floorArt('moon');
    for (const x of [25, 75, 951, 988]) {
      const y = range(514, 594);
      groundCast(x, y, 29, 32);
      poly('#524c80', x - 36, y, x - 17, y - 24, x + 18, y - 34, x + 32, y);
      if (sunlight().sx > 0) poly('#9993be', x + 32, y, x + 18, y - 34, x + 2, y - 15, x, y - 7);
      else poly('#9993be', x - 36, y, x - 17, y - 24, x + 18, y - 34, x, y - 7);
    }
  }
  function palm(x: number, y: number, s: number, flip: number) {
    local(
      x,
      y,
      s * flip,
      () => {
        path('M-21 0 Q57 -141 8 -317 L20 -318 Q77 -139 16 0Z', moonlit('#7f4645', '#29254b'));
        path('M6 -3 Q67 -169 14 -314', null, moonlit('#bd7950', '#495085'), 7);
        for (let i = 0; i < 14; i++) {
          const a = i / 14,
            xx = 8 + 34 * sin(PI * a);
          line(moonlit('#602e3d99', '#10182f91'), 3, xx - 12 + 7 * a, -310 * a, xx + 9, -310 * a + 4);
        }
        for (let i = 0; i < 9; i++) {
          const angle = -1.24 + i * 0.52;
          local(
            12,
            -310,
            1,
            () => {
              path(
                'M-4 5 Q15 -112 141 -65 Q109 -66 92 -52 L95 -63 L74 -47 L78 -56 Q47 -46 32 -17 L32 -28 L0 9Z',
                i % 2 ? moonlit('#128560', '#1a4461') : moonlit('#197153', '#10294a')
              );
              path('M0 0 Q36 -87 141 -65 Q44 -101 0 0', moonlit('#75b832', '#4793a8'));
            },
            angle
          );
        }
        if (!collecting?.panes) for (const a of [-1, 0, 1]) dot(15 + a * 11, -306 + (a === 0 ? 10 : 0), 11, moonlit('#905539', '#45315a'));
      },
      0,
      s
    );
  }
  function cove() {
    sky(674, 220, 64, ['#277bdc', '#56d0f9', '#fffac8']);
    for (let i = 0; i < 9; i++) alpha(0.68, () => cloud(rand() * 1000, range(250, 320), range(1, 2.4)));
    for (const [x, y, w] of [
      [90, 252, 297],
      [303, 331, 157],
      [922, 244, 227],
    ])
      ridge(x, y, w, 414, tone('#57bab0', '#c9668a', '#49467f'));
    water(393, ['#067fb8', '#0cbfc4', '#71f1dc']);
    for (const flip of [1, -1])
      local(
        flip < 0 ? 1000 : 0,
        0,
        flip,
        () => {
          poly('#8d6670', 0, 424, 0, 322, 117, 302, 218, 341, 262, 422);
          for (let i = 0; i < 12; i++) {
            const x = range(0, 226);
            poly('#b48675', x, 320, x + 24, 350, x + 32, 411, x + 12, 422);
          }
          for (let i = 0; i < 38; i++) {
            const x = range(0, 210);
            dot(x, 291 + x * 0.24 + range(0, 12), range(19, 38), pick(moonlit(['#1c8874', '#68b852', '#52a653'], ['#1d4a70', '#45829b', '#2f6684'])));
          }
          for (let i = 0; i < 15; i++) oval(range(0, 283), 411, range(14, 32), range(8, 20), '#755464');
        },
        0,
        1
      );
    local(818, 330, 1, () => {
      poly('#fffbde', -32, 0, -17, -124, 17, -124, 32, 0);
      for (const i of [0, 1]) {
        const y = -101 + i * 59,
          w = 20 + i * 7;
        poly('#ef4a38', -w, y, w, y, w + 3, y + 28, -w - 3, y + 28);
      }
      local(0, 0, sunlight().sx > 0 ? -1 : 1, () => poly('#674b892e', 5, -124, 17, -124, 32, 0, 1, 0), 0, 1);
      rect(-7, -23, 14, 23, ink, 3);
      rect(-20, -158, 40, 36, ink);
      rect(-15, -153, 30, 25, '#ffc347');
      dot(0, -141, 9, '#fff9ab');
      rect(-27, -126, 54, 7, ink, 2);
      poly('#ce3840', -28, -157, 0, -182, 28, -157);
      line(ink, 3, 0, -180, 0, -192);
      dot(0, -193, 3, ink);
    });
    cachePass('mid');
    floorArt('sand');
    shoreline();
    groundShadow();
    const veil = () => rect(0, 120, 1000, 480, grad(120, 379, '#23255b00', light === 1 ? '#bd475630' : '#14205e84'));
    // At night the near plants have their own colours, so the veil stays behind them.
    if (light === 2) veil();
    palm(34, 484, 1.31, 1);
    palm(960, 478, 0.8, -1);
    fronds(18, 527, 1.24);
    fronds(976, 518, 1.08);
    if (light === 1) veil();
  }

  // Refreshed Beach concept. Keep the centre clear for the ball and the surface clear for visitors.
  const tidalSun = [660, 662, 350, 306, 702, 640];
  function seasideSky() {
    const c = [
      ['#1887dc', '#57c9fa', '#abeafa', '#faffed'],
      ['#544594', '#e66b99', '#ff946e', '#ffe391'],
      ['#121847', '#343e92', '#816ac3', '#ffad9e'],
      ['#514b9c', '#c099e0', '#ffa99d', '#ffeaaa'],
      ['#377fd1', '#77c7eb', '#c0ece4', '#fff4ba'],
      ['#040824', '#0d2056', '#1e4885', '#6a83b1'],
    ][timeId];
    rect(0, -top, 1000, 401 + top, grad(0, 401, ...c));
    skyAbove(light ? (timeId === 5 ? 430 : light === 2 ? 180 : 30) : 0);
    const sx = tidalSun[timeId],
      sy = [98, 303, 145, 324, 199, 138][timeId],
      r = [39, 60, 35, 46, 43, 29][timeId];
    let prev = seed;
    if (light) stars(timeId === 5 ? 430 : light === 2 ? 180 : 30);
    seed = prev;
    if (fx.sun) {
      sun = { x: sx, y: sy, r };
      ctx.save();
      roundSkyObject(sx);
      if (light !== 2) {
        for (let i = 0; i < 16; i++) local(sx, sy, 1, () => poly(ray('#fff7b20d', 0, 0, 460), 0, 0, -12, -460, 64, -460), (i * TAU) / 16);
      }
      glow(sx, sy, 320, tone('#ffffc69c', '#ffbe559f', '#8aebff47'));
      glow(sx, sy, 116, tone('#fffcccb3', '#ffd480ce', '#8de7ff4a'));
      dot(sx, sy, r + 7, '#fffada40');
      dot(sx, sy, r, light === 2 ? grad(sy - r, sy + r, '#fffae9', '#ffedb9') : grad(sy - r, sy + r, '#fffef2', '#ffe163'));
      if (light === 2)
        for (const [x, y, z] of [
          [-11, 4, 6],
          [9, 9, 4],
          [12, -12, 6],
          [-4, -14, 2],
        ])
          dot(sx + x, sy + y, z, '#eeddb5');
      ctx.restore();
    }
    for (const [x, y, k, w] of [
      [5, 167, 2.4, 0.91],
      [153, 164, 1.22, 1],
      [224, 94, 0.66, 1.4],
      [351, 128, 0.5, 1.17],
      [878, 290, 1.32, 1.42],
      [22, 315, 1.22, 2],
      [976, 345, 1.28, 1.8],
      [425, 358, 0.5, 1.6],
      [323, 348, 0.43, 1.8],
    ]) {
      alpha(tone(0.88, 0.7, 0.21) * (y > 280 ? 0.58 : 1), () => cloud(x, y, k, w));
    }
    for (let i = 0; i < 32; i++) {
      const y = range(301, 394);
      oval(range(0, 1000), y, range(9, 88), range(0.4, 2.2), tone('#ffffff55', '#ffefd374', '#ffded836'), -0.008);
    }
  }
  function atoll(x: number, flip: number, h: number) {
    local(
      x,
      399,
      flip,
      () => {
        path(
          'M-8 0 L-8 -45 Q18 -82 51 -77 C85 -67 77 -98 129 -79 Q149 -73 164 -53 C188 -27 223 -51 258 -18 L319 0Z',
          tone('#68bfc6', '#d7889b', '#615788')
        );
        path(
          'M-8 0V-64 Q19 -75 44 -56 L61 -55 Q79 -53 98 -34 Q127 -23 141 -32 Q161 -20 188 -17 L255 0Z',
          tone('#309e9e', '#995e86', '#353d77')
        );
        for (let i = 0; i < 86; i++) {
          const n = range(0, 209);
          oval(n, -4 - (1 - n / 215) * (15 + sin(n * 0.11) * 6), range(3, 14), range(3, 9), tone('#218885', '#6e5377', '#26305b'));
        }
        for (const [xx, yy, s] of [
          [128, -9, 0.82],
          [142, -6, 0.62],
          [173, -5, 0.45],
          [79, -12, 0.6],
        ]) {
          const col = tone('#208784', '#6e5377', '#26305b');
          local(xx, yy, s, () => {
            path('M0 0 Q1 -15 12 -26', null, col, 2.4);
            for (let i = 0; i < 6; i++) local(11, -25, 1, () => path('M0 0 Q9 -10 19 1 Q10 -4 0 0', col), -0.94 + i * 0.73);
          });
        }
        path('M0 -6 Q165 -14 241 -3 L279 2H0Z', tone('#ffeab1', '#ffbc8f', '#75749a'));
      },
      0,
      h
    );
  }
  // One continuous silhouette per frond with narrow slits and a sunlit ridge.
  function archLeaf(x: number, y: number, len: number, arc: number, end: number, width: number, palette: string[], flip = 1) {
    local(
      x,
      y,
      flip,
      () => {
        const mid = (t: number) => 4 * t * (1 - t) * arc + end * t,
          thick = (t: number) => width * Math.pow(Math.max(0, sin(PI * t)), 0.73);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(len * 0.5, 2 * arc + end * 0.5 - width, len, end);
        for (let j = 25; j > 0; j--) {
          const t = j / 26,
            p = t * len,
            k = thick(t);
          ctx.lineTo(p + k * 0.38, mid(t) + k);
          if (rand() < 0.75) ctx.lineTo(p - k * 0.13, mid(t) - k * range(0.03, 0.44));
          ctx.lineTo(p - k * 0.08, mid(t) + k * 0.86);
        }
        ctx.closePath();
        paint(palette[0]);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(len * 0.5, 2 * arc + end * 0.5 - width, len, end);
        ctx.quadraticCurveTo(len * 0.5, 2 * arc + end * 0.5 - 2, 0, 0);
        paint(palette[1]);
      },
      0,
      1
    );
  }
  function queenPalm() {
    const trunk = new Path2D('M948 501 C1016 321 937 142 881 84 L894 76 C995 174 1047 357 998 504Z');
    paint(tone('#995e48', '#6a364a', '#29254b'), null, 1, trunk);
    ctx.save();
    ctx.clip(trunk);
    if (sunlight().sx > 0) path('M990 509 C1043 354 992 164 890 71 L1042 44 L1100 510Z', tone('#f6b26e', '#e7784b', '#495085'));
    else path('M961 503 C1021 319 942 127 869 68 L833 78 L855 484Z', tone('#f6b26e', '#e7784b', '#495085'));
    for (let j = 0; j < 20; j++) {
      const y = 63 + 12 * j + 0.57 * j * j;
      path(`M861 ${y + 8} q87 -23 164 0 l0 6 q-100 -15 -164 -1Z`, tone('#633c4380', '#4f1d4180', '#10182f91'));
    }
    ctx.restore();
    const leaf = tone(
      [
        ['#086059', '#0a8165'],
        ['#068568', '#34b266'],
        ['#2ca858', '#8ed54a'],
      ],
      [
        ['#393156', '#543e66'],
        ['#255564', '#547563'],
        ['#687249', '#d99946'],
      ],
      [
        ['#111a38', '#182a50'],
        ['#10294a', '#1a4461'],
        ['#174060', '#26737c'],
      ]
    );
    for (const [len, arc, end, w, p, f] of [
      [112, -52, -112, 21, 0, 1],
      [162, -43, -75, 25, 1, -1],
      [177, -60, 15, 28, 2, -1],
      [163, -72, 45, 25, 2, 1],
      [96, -19, 153, 25, 0, 1],
      [129, -38, 106, 32, 0, -1],
      [182, -39, 65, 33, 1, -1],
      [66, -46, -135, 23, 2, 1],
      [157, -23, 76, 21, 1, 1],
      [49, -22, 141, 31, 1, -1],
    ]) {
      archLeaf(884, 86, len, arc, end, w, leaf[p], f);
    }
    if (collecting?.panes) return;
    for (const [x, y, r] of [
      [900, 94, 15],
      [873, 105, 14],
      [892, 115, 13],
    ]) {
      oval(x, y, r * 0.9, r, tone('#743e39', '#672e43', '#291d3a'), 0.42);
      oval(x - 2, y - 2, r * 0.76, r * 0.85, tone('#b16a3d', '#ab4f3e', '#45315a'), 0.42);
      oval(x - 5, y - 6, 5, 3, tone('#f2b768', '#f89359', '#736496'), -0.7);
    }
  }
  function summerUmbrella() {
    const bright = tone('#fffbea', '#ffe6bc', '#92a2cc'),
      shade = tone('#d7e5df', '#e3a097', '#62668c');
    const red = tone('#ff514f', '#ea484b', '#a63563'),
      dark = tone('#cb3454', '#a12c50', '#65244f');
    oval(52, 498, 17, 3, '#75214f33');
    local(
      29,
      381,
      1,
      () => {
        line('#854147', 7, 0, -58, 0, 119);
        line('#ffe0a6', 3, -1, -58, -1, 118);
        dot(0, -57, 5, bright);
        for (let j = -3; j < 3; j++) {
          const x = j * 29;
          path(`M${x} -6h29v10q-13 18 -29 0Z`, j % 2 ? dark : shade);
        }
        path('M-87 0 Q-75 -43 0 -54 Q73 -44 87 0Z', red);
        path('M-58 0 Q-48 -38 0 -54 Q-24 -35 -29 0ZM0 -54 Q24 -35 29 0H58 Q48 -38 0 -54', bright);
        path('M-87 0 Q-84 -12 -72 -20 L76 -20 L87 0Z', '#7b27501c');
        line(bright, 2, -87, -1, 87, -1);
      },
      -0.21
    );
    for (const [x, y, s, a, c] of [
      [12, 502, 1, -0.12, tone('#13c7c7', '#45c1bb', '#3985a1')],
      [29, 506, 0.72, 0.3, tone('#ffbf25', '#f59c36', '#c48652')],
    ] as const) {
      local(
        x,
        y,
        s,
        () => {
          path('M-15 0 C-29 -59 -14 -109 0 -116 Q30 -88 15 0Z', c, bright, 3);
          poly(bright, -18, -29, -19, -44, 17, -68, 18, -54);
          line(bright, 3, -17, -52, 16, -75);
          line('#6e355431', 2, 0, -113, 0, 0);
        },
        a
      );
    }
  }
  function washedSand() {
    const sand = [
      ['#fff0c1', '#ffda84', '#eeb056'],
      ['#ffe29f', '#ffb46f', '#d87861'],
      ['#e3bfbb', '#c5879c', '#775e8e'],
      ['#ffecb6', '#ffc289', '#dd9482'],
      ['#ffeaae', '#ffcd70', '#e79746'],
      ['#9eabcc', '#7886af', '#53578b'],
    ][timeId];
    rect(0, 463, 1000, 137, grad(466, 600, ...sand));
    for (let j = 0; j < 5100; j++)
      oval(rand() * 1000, range(468, 600), range(0.4, 1.7), range(0.32, 0.9), pick(['#7133421c', '#fffefd55', '#a2612e21']));
    for (let j = 0; j < 65; j++) {
      const x = rand() * 1000,
        y = range(472, 600),
        w = range(3, 37);
      oval(x, y, w, range(0.42, 1.2), pick(['#fffad746', '#76355916']), range(-0.06, 0.06));
    }
    rect(0, 499, 1000, 2, '#63364420');
    prop(976, 502, 'palm', 262, 97);
    prop(53, 496, 'umbrella', 153, 78);
  }
  function seaOats(x: number, y: number, f: number) {
    local(
      x,
      y,
      f,
      () => {
        for (let j = 0; j < 19; j++) {
          const u = range(-15, 33),
            h = range(15, 54),
            w = range(13, 47);
          path(
            `M${u} 0 q${w * 0.36} ${-h * 0.83} ${w} ${-h} q${-w * 0.53} ${h * 0.43} ${-w * 0.8} ${h}Z`,
            pick(tone(['#348854', '#61b856', '#a6cb5b'], ['#62506c', '#97785a', '#dfa249'], ['#142f52', '#2a5873', '#42848a']))
          );
        }
      },
      0,
      1
    );
  }
  function newBeach() {
    seasideSky();
    cachePass('sky');
    atoll(0, 1, 0.85);
    atoll(1000, -0.8, 0.66);
    rect(
      0,
      398,
      1000,
      71,
      grad(
        398,
        469,
        ...[
          ['#1975c1', '#119add', '#24caca', '#76ead6'],
          ['#724585', '#d47997', '#f19991', '#ffd78c'],
          ['#2d327a', '#4359a6', '#567cb6', '#67c6d1'],
          ['#7a70ba', '#bb97d4', '#eea9b5', '#ffe5c9'],
          ['#2579ae', '#25b3c5', '#50d5c1', '#b2f3c9'],
          ['#101c4b', '#183375', '#17548b', '#2489aa'],
        ][timeId]
      )
    );
    rect(0, 398, 1000, 1.5, '#fffada8a');
    for (let i = 0; i < 480; i++) {
      const x = rand() * 1000,
        y = range(399, 462),
        w = range(2, 18);
      oval(x, y, w, range(0.3, 1.2), pick(['#fffffb40', '#18115b1d', '#fdffe841']), range(-0.03, 0.03));
    }
    const sx = tidalSun[timeId];
    glow(sx, 397, 124, tone('#effffe44', '#ffcf7dbf', '#aac3ff4a'));
    for (let i = 0; i < 112; i++) {
      const y = range(399, 465);
      oval(sx + range(-1, 1) * range(9, y - 302), y, range(1, 17), range(0.5, 1.4), tone('#fcffe1b9', '#fff1a7be', '#d5ecff86'));
    }
    cachePass('water');
    washedSand();
    summerUmbrella();
    queenPalm();
    seaOats(-6, 512, 1);
    seaOats(987, 510, -1);
    for (let j = 0; j < 21000; j++) rect(rand() * 1000, rand() * 600, 1.45, 1.5, j % 2 ? '#ffffff0d' : '#34145b08');
  }
  function surf(t: number) {
    const foam = tone('#fffef3', '#fff1d2', '#b4ecff');
    for (let j = 0; j < 46; j++) {
      const x = 122 + ((j * 347) % 756),
        y = 404 + ((j * 163) % 52);
      const k = Math.pow(Math.max(0, sin(j * 2.7 + t * 2.65)), 4);
      if (k > 0.025)
        alpha(k, () => {
          oval(x, y, 8.5, 1.4, foam);
          if (j % 3 === 0) star(x, y, 3.8, foam);
        });
    }
    for (let j = 0; j < 2; j++) {
      const edge = new Path2D();
      for (let x = 72; x <= 956; x += 4) {
        const y = 461 + j * 6 + SWELL * (2.55 * sin(x * 0.034 + t * 0.71) + 1.4 * cos(x * 0.087 - t * 1.35) + 2.4 * sin(t * 1.32 + j * 0.58));
        edge.lineTo(x, y);
      }
      paint(null, j ? '#8f5b6527' : '#ffffff41', j ? 8 : 2, edge);
      paint(null, j ? foam : '#ffffff5c', j ? 3.1 : 1, edge);
    }
  }

  // The first visitor in each pair is a proposal. The second uses the current game artwork.
  function train(single = false) {
    for (let i = single ? 2 : 0; i < 3; i++)
      local(single ? 0 : i * 84 - 84, 0, 1, () => {
        rect(-44, -6, 86, 8, ink, 2);
        rect(-41, -22, 82, 23, '#ffe9c2', i === 2 ? [5, 16, 5, 4] : [7, 6, 4, 4], ink, 1.3);
        rect(-41, -8, 82, 6, '#ef503c', 2);
        for (let j = 0; j < 6; j++) rect(-35 + j * 12, -18, 9, 8, j === 5 && i === 2 ? '#324d7c' : '#495078', 1);
        rect(-13, -19, 12, 17, '#8985a4');
        rect(-10, -16, 6, 6, '#ffe093', 1);
        rect(-26, -24, 24, 2, '#464866');
        if (i === 2) {
          dot(38, -6, 2.4, '#ffffac');
          glow(41, -6, 16, '#ffe688c4');
        }
        for (const x of [-30, 30]) dot(x, 2, 3.8, ink);
      });
  }
  function fan(x: number, y: number, s: number, color: string, lift: number) {
    local(x, y - lift, s, () => {
      line(color, 3, -8, -lift * 0.8, -4, 0, 4, 0, 8, -lift * 0.8);
      oval(0, 0, 5, 6, color);
      dot(-2, -2, 0.85, ink);
      dot(2, -2, 0.85, ink);
    });
  }
  /** The fans who stand up are lighter than the crowd, in its own hues. */
  const fanColor = (n: number) => (n % 3 ? tone('#b9c2e2', '#d9adb9', '#8486bd') : tone('#a3b0da', '#c698ae', '#7174ae'));
  function toucan(t: number) {
    local(
      0,
      0,
      1,
      () => {
        poly('#172345', -9, -1, -36, 3, -33, 10, -8, 8);
        oval(-3, 0, 18, 11, '#172345', -0.28);
        dot(6, -10, 12, '#172345');
        oval(8, -6, 8, 12, '#fff2c5', -0.14);
        path('M12 -15 Q37 -23 39 1 Q33 -4 17 -4Z', '#ffb627', '#502f4d', 1);
        path('M29 -13 Q40 -9 39 1 L29 -3Z', '#e95d30');
        dot(8, -12, 4, '#6adcd3');
        dot(9, -12, 2.4, ink);
        dot(10, -13, 0.8, '#fff');
        local(
          -5,
          -1,
          1,
          () => {
            path('M0 0 Q-6 -23 -40 -18 Q-33 -6 -12 1Z', '#1d3153');
            path('M-7 0 Q-16 -19 -36 -16 Q-30 -10 -10 -1Z', '#3563a5');
          },
          sin(t * 12) * 0.85
        );
      },
      -0.04
    );
  }
  function gondola() {
    line(ink, 3, 7, -4, -7, 0, 1, 15, 1, 25);
    rect(-26, 22, 52, 40, '#ed3a40', 11, '#732b42', 2);
    rect(-26, 28, 52, 18, '#304364', 5);
    for (let i = 0; i < 3; i++) rect(-23 + i * 16, 29, 14, 15, grad(28, 44, '#b9eff7', '#4c7fb2'), 2);
    rect(-26, 47, 52, 3, '#fff6ee');
    rect(-21, 59, 42, 4, '#812343', 2);
    line('#ffe6d7', 2, -3, 54, 4, 54, 0, 51, 0, 57);
  }
  function tumbleweed() {
    for (let i = 0; i < 16; i++) {
      local(
        0,
        0,
        1,
        () => {
          oval(5, 3, 16, 9, null, 0, i % 2 ? '#854121' : '#b76626', 2.2);
          line(i % 2 ? '#ffbb45' : '#914521', 1.6, 0, 0, 19, 3, 24, -3);
          line('#c57a2f', 2, 14, 4, 17, 11, 24, 10);
        },
        i * 2.39
      );
    }
  }
  function rover(t: number) {
    for (const x of [-23, 1, 25]) {
      dot(x, 9, 9, ink);
      dot(x, 9, 5, '#8e98bd');
      local(x, 9, 1, () => line('#d4dbfb', 2, -4, 0, 4, 0), t * 4);
    }
    rect(-32, -13, 64, 17, '#c7cfee', 4, ink, 1.6);
    rect(-32, -6, 64, 5, '#f99e37');
    rect(-20, -18, 23, 9, '#556abc', 1, ink, 1.4);
    line('#6976a1', 4, 15, -14, 15, -31);
    rect(4, -39, 26, 13, '#fffdf2', 4, ink, 1.5);
    dot(22, -33, 6, ink);
    dot(23, -34, 3, '#60d7ff');
    line(ink, 1.8, -25, -14, -30, -41);
    dot(-30, -41, 3.7, '#ff6165');
    for (const x of [-17, -10, -3]) rect(x, -18, 1, 6, '#a4d5fb');
  }
  /** One actor `t` seconds into its turn. Whatever an actor does in the discoveries (a rider, a chaser) is painted first. */
  function actor(id: ArenaActorId, t: number) {
    extras.actor(id, t);
    switch (id) {
      case 'train':
        local(t * 126 - 134, 386, 1, train);
        break;
      case 'wave':
        crowd.lastWave = clock;
        for (let j = 0; j < 3; j++)
          for (let x = 0; x < 1010; x += 13) {
            const y = 411 + j * 9 - (x - 500) ** 2 * 0.000216,
              phase = (x - (t * 155 - 180)) / 61 - j * 0.36;
            if (abs(phase) < 2.5) fan(x, y, 0.76, fanColor(x), 11 * Math.exp(-phase * phase));
          }
        break;
      case 'toucan':
        local(t * 130 - 76, 164 + 32 * sin(t * 1.52), 1, () => toucan(t), 0.13 * cos(t * 1.52));
        break;
      case 'cableCar': {
        const u = t / 15;
        const x = -10 + 970 * u + 50 * u * u,
          y = 223 - 40 * u - 121 * u * u;
        local(x, y, 1.08, gondola, 0.042 * sin(t * 2));
        break;
      }
      case 'hayBale': {
        const x = t * 155 - 65,
          h = abs(sin(t * 4.5));
        groundCast(x, 566, 22, 46, h * 20);
        local(x, 542 - 20 * h, 1, tumbleweed, t * 6.35);
        break;
      }
      case 'lanterns':
        for (let k = 0; k < 2; k++) paper(635 + k * 85 + 17 * sin(t * 0.9 + k), 394 - t * 42 - k * 51, 0.78 + 0.14 * k);
        break;
      case 'rover': {
        // The wheels reach 18 units below the middle of the rover: at every size they stand on the ground line of the shadow.
        const x = t * 81 - 52;
        groundCast(x, ROVER_GROUND, 40 * ROVER_SIZE, 47 * ROVER_SIZE);
        local(x, ROVER_GROUND + (1.4 * sin(t * 8) - 19) * ROVER_SIZE, ROVER_SIZE, () => rover(t), 0.035 * cos(t * 7));
        break;
      }
    }
  }

  /** What was painted since the last pass, from `up` units above y = 0. An opaque pass (the sky without a fade) paints faster. */
  function keepPass(up: number, opaque = false): Pass {
    const c = surface(width, up);
    c.getContext('2d', { alpha: !opaque })!.drawImage(work, 0, (up - top) * unit);
    return { canvas: c, top: up };
  }
  function clearWork() {
    ctx.save();
    ctx.resetTransform();
    ctx.clearRect(0, 0, work.width, work.height);
    ctx.restore();
  }
  function cachePass(name: 'sky' | 'basin' | 'water' | 'mid') {
    if (!collecting) return;
    collecting[name] = name === 'sky' ? keepPass(top, top <= SKY_FADE) : keepPass(name === 'mid' ? midRise : 0);
    clearWork();
  }
  /** Paints the part of a pass that the view shows, down to `to`. */
  function drawPass({ canvas, top: up }: Pass, to = GROUND_FROM) {
    const from = Math.max(-up, Math.min(0, 2 * floor(viewTop / 2)));
    ctx.drawImage(canvas, 0, (up + from) * unit, canvas.width, (to - from) * unit, 0, from, 1000, to - from);
  }
  function movingClouds(t: number) {
    if (key === 'moon') {
      ctx.save();
      roundSkyObject(732);
      ctx.beginPath();
      ctx.arc(732, 165, 102, 0, TAU);
      ctx.clip();
      for (let i = 0; i < 23; i++) {
        const y = ((i * 111) % 185) - 92;
        const x = ((t * CLOUD_SPEED * (2.2 + (i % 4)) + i * 227) % 300) - 150;
        oval(732 + x, 165 + y, 10 + ((i * 13) % 33), 1.3 + ((i * 37) % 4), '#d3ffffa6', x * 0.002);
      }
      ctx.restore();
      return;
    }
    for (const [i, [x, y, s, w, a]] of layers.clouds.entries()) {
      const width = 144 * s * w + 6,
        cycle = 1000 + 2 * width;
      const px = ((x + width + t * CLOUD_SPEED * (3.25 + 1.6 * s + (i % 4) * 1.3)) % cycle) - width;
      alpha(a, () => cloud(px, y, s, w));
    }
  }
  function cityLights(t: number) {
    for (const [x, y, w, h, lit] of layers.lamps) {
      const p = t * (0.48 + (x % 11) * 0.064) + x * 1.37 + y * 0.3;
      const k = Math.pow(Math.max(0, cos(p) * 0.67 + sin(p * 1.71) * 0.33), 3);
      if (k > 0.015) alpha(k * (light ? 0.44 : 0.2), () => rect(x, y, w, h, lit ? '#4c467a' : '#ffe19b'));
    }
    for (const [x, y] of [
      [213, 88],
      [832, 105],
    ]) {
      const k = 0.5 + 0.5 * cos(t * 1.35 + x);
      alpha(0.2 + 0.42 * k, () => {
        glow(x, y, 13, '#ffb558af');
        dot(x, y, 2.1, '#ffee99');
      });
    }
  }
  function wavelets(t: number) {
    const base = key === 'lake' ? 384 : key === 'jungle' ? 427 : key === 'cove' ? 397 : 401;
    const end = key === 'lake' ? 448 : 461;
    for (let i = 0; i < 53; i++) {
      const u = i * 3.436 + t * (0.63 + (i % 4) * 0.16);
      const y = base + ((end - base - 3) * ((i * 53) % 67)) / 67 + 2 * SWELL * sin(u);
      const x = ((i * 293) % 1060) - 35 + 13 * SWELL * cos(u * 0.73);
      const w = 10 + ((i * 53) % 49);
      alpha(0.2 + 0.4 * (0.5 + 0.5 * sin(u + 1)), () => {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + w * 0.5, y - 3.1 * SWELL * cos(u), x + w, y);
        paint(null, key === 'lake' ? '#ffebc1' : '#e5ffff', 1.9);
      });
    }
  }
  function seashore(t: number) {
    const beachNow = key === 'beach';
    if (beachNow || key === 'cove' || key === 'jungle') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(beachNow ? 86 : 66, 458, beachNow ? 859 : 868, 20);
      ctx.clip();
      const water = grad(458, 473, '#ffffff00', tone('#99edda', '#ffe1b3', '#759cc2'));
      const p = new Path2D();
      p.moveTo(63, 458);
      for (let x = 64; x <= 954; x += 4) {
        p.lineTo(x, 467 + SWELL * (2.55 * sin(x * 0.034 + t * 0.71) + 1.4 * cos(x * 0.087 - t * 1.35) + 2.4 * sin(t * 1.32 + 0.58)));
      }
      p.lineTo(954, 458);
      paint(water, null, 0, p);
      surf(t);
      ctx.restore();
    }
  }
  function highCloud(y: number, drift = 0) {
    if (fx.clouds && key !== 'moon') alpha(0.24 * (1 + y / SKY_TOP), () => cloud(((-3.7 * y + drift) % 1320) - 160, y, 1.4, 1.45));
  }
  /** Sky, clouds and water: everything a gimmick may pass in front of. */
  function drawBack(t: number) {
    drawPass(layers.sky!);
    if (fx.clouds) movingClouds(t);
    if (viewTop < -HIGH_CLOUDS) highCloud(-HIGH_CLOUDS, t * 5 * CLOUD_SPEED);
    if (layers.basin) {
      drawPass(layers.basin);
      desertPlants.forEach(desertCactus);
    }
    if (layers.water) {
      drawPass(layers.water);
      if (fx.sea) wavelets(t);
    }
    if (key !== 'cove') drawMid();
  }
  function drawMid() {
    if (layers.mid) drawPass(layers.mid);
  }
  /** The beach and the foreground, painted over the gimmicks of the sky and the sea. */
  function drawFront(t: number) {
    drawPass(front, 600);
    if (fx.sea && layers.water) seashore(t);
    if (key === 'city') cityLights(t);
  }

  function drawPulse(e: Pulse) {
    const u = Math.min(1, e.age / e.life),
      { x, y } = e;
    switch (e.kind) {
      case 'ring':
      case 'spark':
        circlePulse(x, y, u, e.kind === 'spark' ? 19 : 29);
        break;
      case 'dust':
        spray(x, y, u, selected === 6 ? '#adaee9' : selected === 4 ? '#ffbf6a' : '#fff1c7');
        break;
      case 'water':
        circlePulse(x, y, u, 56, true);
        spray(x, y, u, '#ecffff', 6, 18);
        break;
      case 'fruit':
        fallingNut(e);
        break;
      case 'beacon': {
        const k = Math.min(1, 9 * u, 9 * (1 - u)),
          a = u * TAU;
        alpha(k, () => {
          local(
            818,
            189,
            1,
            () => {
              const g = ctx.createLinearGradient(0, 0, -432, 0);
              g.addColorStop(0, '#fffaaf');
              g.addColorStop(0.52, '#fff3b3');
              g.addColorStop(1, '#ffeb9300');
              for (let j = 0; j < 10; j++) {
                const h = 14 + j * 4;
                alpha(tone(0.044, 0.045, 0.04), () => poly(g, 0, -5, -437, -h, -437, h, 0, 5));
              }
            },
            a
          );
          glow(818, 189, 53, '#ffdb6fb5');
          star(818, 189, 19, '#fffcad');
          dot(818, 189, 9, '#fffee0');
        });
        break;
      }
      case 'cheer': {
        const dist = Math.max(x, 1000 - x) * u;
        alpha(Math.min(1, 10 * (1 - u)), () => {
          for (let i = 0; i < 1000; i += 14) {
            const k = Math.max(0, 1 - abs(abs(i - x) - dist) / 87);
            if (!k) continue;
            for (let j = 0; j < 3; j++) {
              const yy = 372 + j * 11 - (i - 500) ** 2 * 0.00026;
              fan(i, yy, 0.8, fanColor(i / 14 + j), k * 13);
            }
          }
          for (let j = 0; j < 9; j++) {
            const a = j * 2.39,
              b = sin(a) * u * 85,
              h = cos(a) * 22;
            local(
              x + b,
              y - 91 * u + 180 * u * u + h * u,
              1,
              () => rect(-2, -4, 4, 8, ['#e8cf9a', '#a9cbe0', '#e6e8f2', '#d9a3ad'][j % 4]),
              9 * u + a
            );
          }
        });
        break;
      }
      case 'fish': {
        const dir = x > 500 ? -1 : 1;
        const p = Math.min(1, u * 1.25);
        if (u < 0.36) spray(x, y, u / 0.36, '#efffff', 8, 26);
        if (p < 1)
          alpha(Math.min(1, p * 9, (1 - p) * 9), () => {
            local(
              x + dir * (34 + 26 * p),
              y,
              dir * 1.36,
              () => visitor({ type: 'fish', x: 0, y: 0, t: 60 * p, dir: 1, done: false }, true),
              0,
              1.36
            );
          });
        if (u > 0.72) spray(x + dir * 94, y, (u - 0.72) / 0.28, '#eefffc', 9, 32);
        circlePulse(x, y, u, 46, true);
        break;
      }
      case 'powder':
        alpha(1 - u * u, () => {
          for (let i = 0; i < 32; i++) {
            const xx = x + sin(i * 14) * u * 65,
              yy = y - 160 * u * (1 - u) * ((i % 5) * 0.28) + u * u * 80;
            dot(xx, yy, 1.7 + (i % 4), '#fefeff');
            if (i % 6 === 0) star(xx, yy, 7, '#fff');
          }
        });
        break;
      case 'lantern':
        alpha(Math.min(1, 10 * u, (1 - u) * 7), () => {
          const dx = (x > 500 ? -1 : 1) * u * 154,
            dy = -Math.min(186, y + 18) * u * u;
          paper(x + dx + 12 * sin(u * 6), y + dy + 19 * sin(PI * u), 0.91 - 0.28 * u);
          for (let j = 0; j < 7; j++) {
            const v = (u * 2 + j / 7) % 1;
            alpha(1 - v, () => star(x + dx + 17 * sin(6 * u + j), y + dy + 17 + 37 * v, 2 + (j % 3), '#ffed97'));
          }
        });
        break;
      case 'radio':
      case 'earth': {
        const out = e.kind === 'radio';
        const x0 = out ? 869 : 732 + 57 / sceneScale,
          y0 = out ? 236 : 192;
        for (let j = 0; j < 3; j++) {
          const v = Math.max(0, Math.min(1, (u - 0.14 * j) * 1.44));
          alpha(sin(v * PI), () => {
            const a = out ? 3.59 : 0.45;
            ctx.beginPath();
            ctx.arc(x0, y0, 12 + v * 93, a - 0.48, a + 0.48);
            paint(null, '#1ccff997', 8);
            paint(null, '#e1ffff', 3);
          });
        }
        alpha(sin(PI * u), () => {
          glow(869, 236, 38, '#74f3ffb0');
          dot(869, 236, 6, '#ebffff');
          glow(732 + 58 / sceneScale, 190, 43, '#affffcb0');
          star(732 + 58 / sceneScale, 190, 10, '#efffff');
        });
        break;
      }
    }
  }
  /** The crowd does one wave, then rests: a tap in the break gets its ring, the bear and the camera flashes, but no wave. */
  function crowdRested() {
    if (clock - crowd.lastWave < WAVE_BREAK_SECONDS) return false;
    crowd.lastWave = clock;
    return true;
  }
  function drawTouches() {
    if (selected === 0 || selected === 3) switchedWindows();
    if (selected === 4) desertPlants.forEach(plantShadow);
    if (selected === 7) {
      palmFruit('west');
      palmFruit('east');
    }
    if (selected === 8) palmFruit('beach');
    for (const e of pulses) drawPulse(e);
  }

  function closestSpot(x: number, y: number, items: number[][]) {
    let best = null,
      dd = Infinity;
    for (const [cx, cy, r] of items) {
      const d = (cx - x) ** 2 + (cy - y) ** 2;
      if (d < (r || 36) ** 2 && d < dd) {
        best = { x: cx, y: cy };
        dd = d;
      }
    }
    return best;
  }
  function spotAt(x: number, y: number): Spot {
    const inBox = (l: number, t: number, r: number, b: number) => x >= l && x <= r && y >= t && y <= b;
    const onPalm = (key: string) => ({ kind: 'fruit', key, x: grove[key].x, y: grove[key].y });
    let target;
    switch (selected) {
      case 0:
        target = paneAt(x, y);
        if (target) return target;
        break;
      case 1:
        if (
          (y > 249 - (x - 500) ** 2 * 0.0004 && y < 464) ||
          closestSpot(x, y, [
            [60, 90, 64],
            [229, 173, 63],
            [771, 173, 63],
            [940, 90, 64],
          ])
        )
          return { kind: 'cheer', x, y };
        break;
      case 2:
        if (inBox(726, 198, 857, 435) || inBox(659, 338, 721, 435) || inBox(214, 282, 268, 431)) return { kind: 'fish', x, y: 436 };
        if (inBox(0, 420, 1000, 465)) return { kind: 'water', x, y };
        break;
      case 3:
        if (inBox(107, 340, 224, 445) || inBox(772, 340, 887, 445)) return paneAt(x, y, 74) ?? { kind: 'powder', x, y };
        if (y > 188 && y < 495 && (x < 261 || x > 730)) return { kind: 'powder', x, y: Math.max(y, 305) };
        if (y >= 465) return { kind: 'powder', x, y };
        break;
      case 4:
        target = cactusSpot(x, y);
        if (target) return target;
        break;
      case 5:
        target = closestSpot(x, y, pendants);
        if (target) return { ...target, kind: 'lantern' };
        if (inBox(0, 381, 1000, 450)) return { kind: 'water', x, y };
        break;
      case 6:
        if (inBox(833, 207, 990, 442)) return { kind: 'radio', x: 869, y: 236 };
        if (((x - 732) * sceneScale) ** 2 + (y - 165) ** 2 < 109 ** 2) return { kind: 'earth', x: 732, y: 165 };
        break;
      case 7:
        if (inBox(775, 127, 860, 340)) return { kind: 'beacon', x: 818, y: 189 };
        if (inBox(0, 0, 113, 485) || inBox(0, 0, 218, 156)) return onPalm('west');
        if (inBox(898, 149, 1000, 492) || inBox(863, 148, 1000, 280)) return onPalm('east');
        if (inBox(85, 396, 915, 467)) return { kind: 'water', x, y };
        break;
      case 8: {
        if (inBox(703, 0, 1000, 175) || inBox(810, 160, 1000, 226) || inBox(928, 216, 1000, 501)) return onPalm('beach');
        if (y >= 397 && y <= 469) return { kind: 'fish', x, y: 436 };
        break;
      }
    }
    return { kind: y > 466 ? 'dust' : 'spark', x, y };
  }
  function activateSpot(spot: Spot, x = spot.x, y = spot.y) {
    const { kind, key = '', id = '' } = spot;
    const primary = kind !== 'spark' && kind !== 'dust' && kind !== 'water';
    if (kind === 'window') {
      const lit = !(switchedPanes.get(id) ?? spot.on);
      switchedPanes.set(id, lit);
      if (
        selected === 0 &&
        lit &&
        layers.panes.filter((p) => Math.abs(p.y - spot.y) < 2 && Math.abs(p.x - spot.x) < 24 && (switchedPanes.get(p.id) ?? p.on)).length >=
          3
      )
        extras.smile(spot.x, spot.y);
    } else if (kind === 'flip') {
      const from = armValue(id);
      for (const e of pulses) if (e.kind === 'flip' && e.id === id) e.kind = 'spent';
      arms.set(id, !arms.get(id));
      addPulse('flip', spot, 0.39, { from });
      if (id.endsWith('/1') && [...arms].filter(([a, b]) => b && a.endsWith('/1')).length >= 2) extras.duet(spot.x, spot.y);
    } else if (kind === 'fruit') {
      const tree = grove[key];
      let slot = -1,
        distance = Infinity;
      tree.fruit.forEach(([fx, fy], n) => {
        if (pulses.some((a) => a.kind === 'fruit' && a.key === key && a.slot === n)) return;
        const d = (fx - x) ** 2 + (fy - y) ** 2;
        if (d < distance) {
          slot = n;
          distance = d;
        }
      });
      if (slot < 0) return null;
      addPulse(kind, spot, 2.45, { slot });
    } else if (kind === 'beacon') {
      for (const e of pulses) if (e.kind === kind) e.kind = 'spent';
      addPulse(kind, spot, 2.25);
    } else if (kind !== 'cheer' || crowdRested()) {
      addPulse(
        kind,
        spot,
        (
          { dust: 0.38, fish: 1.04, water: 0.76, lantern: 2.1, cheer: 1.6, powder: 0.95, radio: 1.56, earth: 1.32, spark: 0.4 } as Record<
            string,
            number
          >
        )[kind] ?? 0.4
      );
    }
    if (primary) {
      addPulse('ring', { x: kind === 'window' ? spot.x : x, y: kind === 'window' ? spot.y : y }, 0.41);
    }
    return kind;
  }

  backdrop(selected, timeId);
  // Part of the cached foreground: no cost per frame. It draws no random numbers, so the scenery stays the same.
  if (fx.gimmicks) decor?.paint(ctx, light === 2, sceneScale);
  collecting = null;
  const front = keepPass(rise);
  if (top > 2 * HIGH_CLOUDS) {
    // The clouds further up stand still in the cached sky: that costs nothing per frame.
    clearWork();
    for (let y = -2 * HIGH_CLOUDS; y > -SKY_FADE; y -= HIGH_CLOUDS) highCloud(y);
    layers.sky!.canvas.getContext('2d')!.drawImage(work, 0, 0);
  }
  if (top > SKY_FADE) {
    const at = (y: number) => Math.max(0, Math.min(1, (y + top) / (600 + top)));
    fadeMask(layers.sky!.canvas.getContext('2d')!, [[0, Math.max(0, (SKY_TOP - top) / (SKY_TOP - SKY_FADE))], [at(-0.6 * SKY_TOP - 0.4 * SKY_FADE), 0.42], [at(-SKY_FADE), 1], [1, 1]]);
  }
  // Every pass is copied. A canvas of no size gives its memory back at once, 5 to 12 MB on phones and tablets.
  work.width = work.height = 0;
  ctx = target;
  ({ local, alpha, paint, rect, oval, dot, path, poly, line, grad, glow, star } = brushes(ctx));
  let viewTop = 0,
    clock = 0,
    still = false;
  const extras = discoveries(ctx, key, light === 2, groundCast, bottle);
  const figure = extraPainter(ctx, key, light === 2, sceneScale);
  const lower = surface(8);
  // Blend the lower edge into an extended ground on portrait screens. Downsampling removes the streaks that stretching a single
  // full-resolution row of sand grains would create.
  const flat = surface(width);
  for (const layer of [layers.sky, layers.basin, layers.water, front]) if (layer) flat.getContext('2d')!.drawImage(layer.canvas, 0, -layer.top * unit);
  lower.getContext('2d')!.drawImage(flat, 0, flat.height - 6, width, 6, 0, 0, 8, lower.height);
  const below =
    key === 'moon'
      ? '#706494'
      : key === 'snow'
        ? '#82aed7'
        : key === 'lake'
          ? '#84433f'
          : key === 'canyon'
            ? '#b95132'
            : tone('#e39f4f', '#c46d56', '#8a5871');
  // The extra ground is painted once and fades to nothing at its far edge, so the page behind the canvas shows through there and the
  // scene has no edge. It also laps BLEND units over the art, fully opaque at the art's edge and fading inward: whatever the art ends
  // in melts into the extension instead of being cut. The sky needs none of this: it is painted as high as the screen shows it.
  const BLEND = 64;
  /** Paints into a canvas that holds `height` art units, with the art's units scaled to its pixels. */
  function extension(height: number, paintIn: (c: CanvasRenderingContext2D) => void) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = Math.ceil(height * unit);
    const g = c.getContext('2d')!;
    g.scale(unit, c.height / height);
    paintIn(g);
    g.setTransform(1, 0, 0, 1, 0, 0);
    return c;
  }
  const groundHeight = BLEND + EXTEND_BOTTOM;
  const groundBelow = extension(groundHeight, (g) => {
    g.drawImage(lower, 0, 0, 1000, BLEND);
    g.save();
    g.translate(0, groundHeight);
    g.scale(1, -1);
    g.drawImage(lower, 0, 0, 1000, EXTEND_BOTTOM);
    g.restore();
    const toSolid = g.createLinearGradient(0, BLEND, 0, BLEND + EXTEND_BOTTOM * 0.5);
    toSolid.addColorStop(0, below + '00');
    toSolid.addColorStop(1, below);
    g.fillStyle = toSolid;
    g.fillRect(0, BLEND, 1000, EXTEND_BOTTOM);
    if (key === 'lake') {
      g.strokeStyle = '#58243e66';
      g.lineWidth = 2;
      for (let y = BLEND + 3; y < groundHeight; y += 25) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(1000, y);
        g.stroke();
      }
    } else
      for (let j = 0; j < EXTEND_BOTTOM * 0.33; j++) {
        g.fillStyle = j % 2 ? '#ffffff26' : '#61323d24';
        g.beginPath();
        g.ellipse((j * 127) % 1000, BLEND + ((j * 313) % EXTEND_BOTTOM), (j % 7) + 1, 0.92, 0, 0, TAU);
        g.fill();
      }
    const shade = g.createLinearGradient(0, BLEND, 0, groundHeight);
    shade.addColorStop(0, '#371d4100');
    shade.addColorStop(1, '#371d4188');
    g.fillStyle = shade;
    g.fillRect(0, BLEND, 1000, EXTEND_BOTTOM);
    const b = BLEND / groundHeight;
    fadeMask(g, [[0, 0], [b * 0.35, 0.2], [b * 0.7, 0.62], [b, 1], [b + (1 - b) * 0.35, 0.86], [b + (1 - b) * 0.75, 0.3], [1, 0]]);
  });
  return {
    shadow: sunlight(),
    sun,
    objectShadow,
    groundCast,
    tap(x: number, y: number, ground: boolean) {
      if (!fx.gimmicks) return null;
      const hit = spotAt(x, y);
      const nut = pulses.find((e) => e.kind === 'fruit' && e.key === 'beach' && e.age > 1.17 && Math.hypot(e.x - x, e.y - y) < 35);
      if (nut) {
        nut.hidden = true;
        addPulse('ring', { x, y }, 0.36);
        return 'thief';
      }
      if (!still && extras.interact(x, y, hit.kind, fx.sea)) return 'message';
      if (!ground && ['spark', 'dust', 'water', 'powder'].includes(hit.kind)) return null;
      if (!fx.sea && ['water', 'fish'].includes(hit.kind)) return null;
      return activateSpot(hit, x, y);
    },
    /** The small figure of the arena under a tap (#2943). It lies over the older targets, so ask it before `tap`. */
    tapExtra: (x: number, y: number, viewScale: number): { id: ArenaExtraId; part: number } | null => (fx.gimmicks ? figure.hit(x, y, viewScale) : null),
    /** Sky, clouds and water, without the rocks of the cove (`paintHeadlands`). The sea and sky gimmicks go over this and under `paintFront`. */
    paintBack(seconds: number, reduced: boolean, y0: number) {
      still = reduced;
      agePulses(Math.max(0, seconds - clock));
      clock = seconds;
      viewTop = Math.min(0, y0);
      drawBack(reduced ? 0 : clock);
    },
    /** The rocks on both sides of the cove, over the water and over what floats behind them. The other arenas have them in the back. */
    paintHeadlands() {
      if (key === 'cove') drawMid();
    },
    /** The beach and foreground, then the figure of the arena, the actors that cross the scene and the taps. */
    paintFront(y1: number, actors: readonly ArenaActor[], extra?: ArenaExtra | null) {
      const t = still ? 0 : clock;
      drawFront(t);
      // The extra ground below goes over the foreground, so that nothing in the art ends in a cut at the bottom.
      if (y1 > 600) ctx.drawImage(groundBelow, 0, 600 - BLEND, 1000, groundHeight);
      if (fx.gimmicks && !still) {
        extras.draw(t, fx.sea);
        figure.draw(t, extra, false);
        if (selected === 7) glow(818, 189, 22, '#fff37c68');
        for (const a of actors) actor(a.id, a.t / ACTOR_TICKS_PER_SECOND);
      } else if (fx.gimmicks) figure.draw(t, extra, true);
      drawTouches();
    },
  };
}
