import type { Arena } from '../../config/arenas';
import { ARENA_EXTRAS, BIRD_LEAVE, CALL_SECONDS, CAT_HOP_SECONDS, CAT_WALK, cuckooSeconds, DOGS_LEAVE, DOGS_UP, DRAGON_DIVE, DRAGON_UP, EXTRA_TICKS_PER_SECOND, extraAtRest, KEEPER_BITE, KEEPER_THROW, TINT_TICKS, type ArenaExtra, type ArenaExtraId } from '../../config/arena-extras';
import { brushes } from './brushes';

const { sin, cos, PI, min, max, floor } = Math;
/** The figures are drawn in pixels of a 844 x 390 phone, where one world unit has 0.65 of them. */
const SIZE = 1 / 0.65;
/** Radius of the tap spot in CSS pixels. The prairie dogs stand close together. */
const TAP_RADIUS = 24, DOG_RADIUS = 15;
const clamp = (v: number, a = 0, b = 1) => min(b, max(a, v));
const ease = (v: number) => { v = clamp(v); return v * v * (3 - 2 * v); };
const span = (t: number, a: number, b: number) => ease((t - a) / (b - a));
/** 0, 1 and 0 again between a and b, with ramps of `r` seconds. */
const hold = (t: number, a: number, b: number, r: number) => min(span(t, a, a + r), 1 - span(t, b - r, b));
const ink = '#1d2340';
const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
/** A colour between two `#rrggbb` colours. */
function mix(a: string, b: string, k: number): string {
  const to = channels(b);
  return `#${channels(a).map((v, i) => Math.round(v + (to[i]! - v) * k).toString(16).padStart(2, '0')).join('')}`;
}
/** The prairie dogs in art units, with their size, and how long each one hides after a smash. */
const DOGS = [{ x: 32, y: 508, size: 1.14, hides: 0.5 }, { x: 56, y: 515, size: 1, hides: 1.4 }, { x: 77, y: 526, size: 1.08, hides: 0.9 }] as const;
/** The top edge of the rock before them, in art units. Whatever lies below it stays hidden. */
const ROCK = [[-20, 350], [260, 350], [260, 560], [95, 549], [71, 515], [22, 499], [0, 520], [-20, 520]] as const;
const CHAMELEON = 'M-15 -4Q-13 -17 1 -17Q12 -17 15 -8Q13 0 0 0Q-11 0 -15 -4Z', TAIL = 'M-13 -5Q-25 -4 -25 4Q-25 12 -17 12Q-10 11 -12 5Q-15 2 -18 5';

/** Art x of the moon flower. It stands left of the flag pole where the screen has room for that. The poles are 400 world units from the middle. */
export function flowerX(sceneScale: number): number {
  const bell = 21 * SIZE, beforePole = 500 * sceneScale - 400 - bell;
  return (beforePole < bell ? 59 * sceneScale : min(59 * sceneScale, beforePole)) / sceneScale;
}

/**
 * The small figure of one arena (#2943). It stands in the art, whose width follows the screen, but keeps its own proportions:
 * `sceneScale` is that stretch. All of it lies behind the net, the players and the ball.
 */
export function extraPainter(ctx: CanvasRenderingContext2D, arena: Arena, night: boolean, sceneScale: number) {
  const { local, alpha, rect, oval, dot, path, poly, line, glow, star } = brushes(ctx);
  const id = ARENA_EXTRAS[arena]?.id;
  let shown = extraAtRest(id ?? 'cat'), still = true;

  /** Both ends of the walk on the left roof, which reaches x = 91. The tail reaches 22 pixels to the left and must not touch the screen edge. */
  const roof = [24 * SIZE / sceneScale, min(69, 91 - 14 * SIZE / sceneScale)] as const;
  /** The prairie dogs move left along the rock as far as the last one needs to stay over it, and beside the flag pole where one stands there. */
  const pole = 500 - 400 / sceneScale, aside = max(0, DOGS[2].x + 10 * SIZE / sceneScale - (pole > 60 ? min(89, pole - 4) : 89));
  const pack = DOGS.map(dog => ({ ...dog, x: dog.x - aside, y: dog.y - aside * 0.35 }));
  /** The dragon comes up here, at the right edge, and beside the flag pole where that stands in its way. The keeper keeps clear of the left one. */
  const px = SIZE / sceneScale, rightPole = 500 + 400 / sceneScale;
  const dragonX = Math.abs(930 - rightPole) > 20 * px ? 930 : rightPole + (rightPole + 38 * px < 1000 ? 20 : -20) * px;
  const keeperX = pole < 133 - 28 * px || pole > 133 + 42 * px ? 133 : pole - 43 * px > 110 ? pole - 43 * px : pole + 30 * px;
  /** The bird walks beside the court where there is a strip for it, else on the sand in front. In phone pixels from the left edge of the screen. */
  const strip = sceneScale > 1.099, reach = strip ? min(92, pole / px - 20) : (500 * sceneScale - 250) / SIZE, sand = strip ? 494 : 548;
  /** With reduced motion a tap is answered by a picture that stands still as long as the answer runs. */
  let answered = false;
  const seconds = (ticks: number) => ticks / EXTRA_TICKS_PER_SECOND;
  function catX(): number {
    const from = roof[shown.turns % 2]!, to = roof[1 - shown.turns % 2]!;
    return shown.turn < 0 || still ? from : from + (to - from) * clamp((seconds(shown.turn) - CAT_WALK[0]) / (CAT_WALK[1] - CAT_WALK[0]));
  }

  function cat(clock: number) {
    const fur = night ? '#e08a4e' : '#f79b45', dark = night ? '#a9583a' : '#cf6a2b', pale = night ? '#efd6c4' : '#fff0dc';
    const t = shown.turn < 0 || still ? -1 : seconds(shown.turn), tap = shown.tap < 0 || still ? 99 : seconds(shown.tap);
    const hops = tap < CAT_HOP_SECONDS, hop = hops ? sin(tap / CAT_HOP_SECONDS * PI) * 11 : 0, look = clamp(shown.ballX / 800) * 4.8 - 2.4;
    function eye(x: number, y: number, open: boolean) {
      if (!open) { path(`M${x - 1.6} ${y}q1.6 1.6 3.2 0`, null, ink, 1); return; }
      if (night) glow(x, y, 5, '#d7ff6a90');
      oval(x, y, 1.35, 1.75, night ? '#e4ff8a' : ink);
      if (night) oval(x, y, 0.5, 1.5, ink);
    }
    const head = (x: number, y: number, open: boolean, dx = 0, yawn = 0) => local(x, y, 1, () => {
      for (const s of [-1, 1]) path(`M${s * 7} -2L${s * 6.6} -10L${s * 1.6} -6.4Z`, fur, ink, 1.1);
      oval(0, 0, 8, 6.8, fur, 0, ink, 1.1);
      for (const s of [-2.4, 0, 2.4]) line(dark, 1.2, s, -6.2, s * 0.8, -3.9);
      oval(dx * 0.5, 2.7, 3.8, 2.7, pale);
      eye(-3 + dx, -0.5, open); eye(3 + dx, -0.5, open);
      poly('#e8637a', dx * 0.6 - 1.1, 1.2, dx * 0.6 + 1.1, 1.2, dx * 0.6, 2.4);
      if (yawn > 0.05) oval(dx * 0.6, 4, 1.9 * yawn, 2.5 * yawn, '#a33550');
      for (const s of [-1, 1]) line('#ffffffb0', 0.6, s * 4 + dx * 0.4, 2.4, s * 10 + dx * 0.4, 1.4);
    });
    /** A tail is one line in ink and a thinner one in fur over it. */
    const tail = (d: string) => { path(d, null, ink, 4.6); path(d, null, fur, 2.8); };
    if (tap > 2.5 && t < 1.6) sleeping();
    else if (t > CAT_WALK[0] && t < CAT_WALK[1] && !hops) local(0, 0, 1.06 * (shown.turns % 2 ? -1 : 1), walking, 0, 1.06);
    else local(0, -hop, 1.06, sitting);
    if (answered || tap >= 0.3 && tap < 2.6) for (let i = 0; i < 3; i++) {
      const u = answered ? 0.5 : (tap - 0.3 - i * 0.35) / 1.4;
      if (u > 0 && u < 1) alpha(sin(u * PI), () => local((i - 1) * 9 + sin(u * 7) * 2, -32 - u * 22, 0.75, () => path('M0 5C-10 -2 -5 -9 0 -4C5 -9 10 -2 0 5Z', '#ff6b8d')));
    }
    function sleeping() {
      local(0, 0, 1.06, () => {
        const b = still ? 0 : sin(clock * 2) * 0.4;
        oval(0, -6 - b * 0.5, 13, 7 + b, fur, 0, ink, 1.2);
        for (const s of [-3, 1, 5]) line(dark, 1.4, s, -12.4, s + 1, -8.6);
        tail('M-12 -4Q-9 3 5 -1');
        head(8, -6, false);
        if (!still) for (let i = 0; i < 2; i++) {
          const u = (clock * 0.35 + i * 0.5) % 1;
          alpha(sin(u * PI) * 0.9, () => path(`M${17 + u * 7} ${-15 - u * 13}h${3 + u * 2}l${-3 - u * 2} ${4 + u * 2}h${3 + u * 2}`, null, night ? '#dfe4ff' : '#ffffff', 1.4));
        }
      });
    }
    function walking() {
      const w = t * 9;
      tail('M-10 -11q-9 -2 -9 -10q0 -4 3 -5');
      for (const [q, p] of [[-7, 0], [-4, 2], [5, 1], [8, 3]] as const) {
        const s = sin(w + p * 1.6) * 3;
        line(ink, 4.2, q, -7, q + s, -0.6);
        line(p % 2 ? fur : dark, 2.4, q, -7, q + s, -0.8);
      }
      oval(0, -10, 12, 5.4, fur, 0, ink, 1.2);
      for (const s of [-5, -1, 3]) line(dark, 1.4, s, -15, s, -11.6);
      head(12, -15 + sin(w) * 0.5, true, 1.6);
    }
    function sitting() {
      const sway = sin(clock * 2.3) * 3, yawn = hold(t, 2, 3.6, 0.4);
      tail(`M-5 -2q-10 -1 ${-10 + sway} -10q0 -5 ${3 + sway * 0.5} -6`);
      path('M-7 0Q-9 -14 0 -16Q9 -14 7 0Z', fur, ink, 1.2);
      path('M-3 0Q-3 -10 0 -12Q3 -10 3 0Z', pale);
      for (const s of [-1, 1]) oval(s * 3.6, -1, 3, 1.8, pale, 0, ink, 0.9);
      head(0, -20 - yawn, tap > 2.4 ? yawn < 0.4 : tap < 0.6, look * 0.8, yawn);
    }
  }

  function flower(clock: number) {
    const s = floor(shown.step) + ease(shown.step % 1), open = span(s, 3.15, 4), tap = shown.tap < 0 || still ? 99 : seconds(shown.tap);
    const lean = still ? 0 : tap < 1.8 ? sin(tap * 13) * 0.22 * (1 - tap / 1.8) : sin(clock * 1.1) * 0.035, sway = still ? 0 : sin(clock) * 0.6;
    oval(0, 1, 19, 3.6, '#3a34604d');
    glow(0, -20, 34, s > 3 ? '#ff9fd238' : '#9ff3ff2e');
    path('M-13 -4Q0 -11 13 -4V-2H-13Z', '#7b4a38');
    for (const q of [-6, 1, 7]) dot(q, -5.4, 0.9, '#a87355');
    local(0, -7, 1.08, () => plant(), lean);
    // The glass bell: two strokes and a shine.
    path('M-15 -2V-27Q-15 -46 0 -46Q15 -46 15 -27V-2Z', '#d9f6ff24', '#e6fbff', 1.6);
    path('M-10.6 -14V-28Q-10 -36 -6 -39.6', null, '#ffffffc8', 2);
    dot(0, -48, 2.4, '#e6fbff');
    rect(-18, -3.4, 36, 5, '#aeb6e2', 2.4, ink, 1.3);
    for (const [from, n] of [[answered ? 0.75 : tap, 3], [still || shown.opened < 0 ? 99 : seconds(shown.opened), 5]] as const) if (from < 1.5) for (let i = 0; i < n; i++) {
      const u = from / 1.5, a = -PI / 2 + (i - (n - 1) / 2) * 0.55;
      alpha(sin(u * PI), () => star(cos(a) * (18 + u * 14), -28 + sin(a) * (18 + u * 14), 3.6, '#fff6c2'));
    }
    function plant() {
      if (s < 0.05) { dot(0, -0.6, 1.6, '#ffd98a'); return; }
      const h = 5 * clamp(s) + 7 * clamp(s - 1) + 5 * clamp(s - 2) + 2 * clamp(s - 3);
      const stem = `M0 0Q${sway - 2} ${-h * 0.5} 0 ${-h}`;
      path(stem, null, ink, 3.8); path(stem, null, '#58c36b', 2.3);
      const leaf = (y: number, d: number, k: number) => { if (k > 0.05) local(-0.6, y, k, () => path(`M0 0Q${d * 4} -7 ${d * 11} -5Q${d * 8} 2 0 0Z`, '#7ee06f', ink, 1)); };
      if (s <= 1) { leaf(-h + 0.6, 1, 0.62 * s); leaf(-h + 0.6, -1, 0.62 * s); }
      else { leaf(-4, 1, 0.72); leaf(-7, -1, 0.72 * clamp(s - 0.7)); leaf(-11, 1, 0.6 * clamp(s - 2)); }
      if (s > 2) local(0, -h, 1, () => bloom(clamp(s - 2)));
    }
    function bloom(k: number) {
      if (open < 0.05) {
        oval(0, -3.4 * k, 3.8 * k, 5.2 * k, '#ff7fb4', 0, ink, 1.1);
        path(`M${-3.6 * k} ${-k}Q0 ${-5 * k} ${3.6 * k} ${-k}Q0 ${2.6 * k} ${-3.6 * k} ${-k}Z`, '#58c36b');
        return;
      }
      for (let i = 0; i < 7; i++) local(0, -3, (0.5 + 0.5 * open) * 0.86, () => oval(0, -7.6, 3.7, 5.2, i % 2 ? '#ff7fb4' : '#ffa3cb', 0, ink, 1), i / 7 * PI * 2 + 0.2);
      oval(0, -3, 5.6, 5.6, '#ffd04a', 0, ink, 1.1);
      const blink = !still && clock % 3.4 < 0.14;
      for (const q of [-2, 2]) if (blink) line(ink, 1, q - 1, -3.8, q + 1, -3.8); else dot(q, -3.8, 0.95, ink);
      path('M-2 -1.6q2 1.8 4 0', null, ink, 1);
    }
  }

  /** How far a prairie dog is out of its hole, 0 to 1. */
  function dogUp(i: number): number {
    if (shown.turn < 0 || still) return 0;
    // From `leave` on they go down one by one, and one that is not out by then stays where it is.
    const t = seconds(shown.turn), leave = seconds(shown.end) - DOGS_LEAVE, up = DOGS_UP + i * 0.55, down = leave + i * 0.3;
    const u = span(min(t, leave), up, up + 0.28) * (1 - span(t, down, down + 0.28)), s = seconds(shown.smash);
    // The first dog looks out again after a second, before the others dare to.
    const hidden = shown.smash < 0 ? 0 : hold(s, 0, 1.5 + DOGS[i]!.hides, 0.16) * (i ? 1 : 1 - 0.38 * span(s, 1, 1.16));
    return u * (1 - hidden) * (shown.ducks[i]! < 0 ? 1 : 1 - hold(seconds(shown.ducks[i]!), 0, 2.1, 0.16));
  }
  function dogs() {
    if (shown.turn < 0 || still) return;
    const px = (x: number) => (x - DOGS[0].x) * sceneScale / SIZE, py = (y: number) => (y - DOGS[0].y) / SIZE;
    const fur = night ? '#b98569' : '#dba05c', dark = night ? '#7f5552' : '#a86a35', pale = night ? '#e2c0a4' : '#ffe3b3', look = (clamp(shown.ballX / 800) * 2 - 1) * 2.6;
    ctx.save(); ctx.beginPath();
    for (const [x, y] of ROCK) ctx.lineTo(px(x), py(y));
    ctx.closePath(); ctx.clip();
    pack.forEach(({ x, y, size }, i) => {
      const u = dogUp(i);
      if (u > 0.01) local(px(x), py(y) + 30 * (1 - u), size, () => {
        path('M-8 6Q-10 -14 -5 -19H5Q10 -14 8 6Z', fur, ink, 1.3);
        oval(0, -4, 4.6, 9, pale);
        for (const s of [-1, 1]) { oval(s * 4.4, -9, 1.9, 4.2, dark, s * 0.5); oval(s * 6.2, -28.5, 2.2, 2.2, dark, 0, ink, 0.9); }
        oval(0, -23, 8, 7.4, fur, 0, ink, 1.3);
        oval(look * 0.8, -20.3, 4.2, 3.2, pale);
        for (const s of [-1, 1]) { dot(s * 3.3 + look, -24.2, 1.5, ink); dot(s * 3.3 + look + 0.4, -24.7, 0.5, '#fff'); }
        oval(look * 1.1, -21.6, 1.7, 1.2, ink);
        rect(look * 1.1 - 1.4, -19.4, 2.8, 2.4, '#fff', 0.6, ink, 0.7);
      });
    });
    ctx.restore();
  }

  function cuckoo() {
    const calling = shown.call >= 0, n = calling ? shown.calls : 1, length = cuckooSeconds(n);
    const u = answered ? 1.17 : still ? -1 : calling ? seconds(shown.call) : shown.tap < 0 ? -1 : seconds(shown.tap), open = u < 0 ? 0 : hold(u, 0, length, 0.28);
    const blue = night ? '#5f7fd6' : '#4f86e8';
    rect(-8.5, -8.5, 17, 17, '#4b1c2c', [5, 5, 1, 1], ink, 1.2);
    // Two shutters with a heart.
    for (const s of [-1, 1]) {
      const w = -s * 8.5 * (1 - open * 0.72);
      local(s * 8.5, 0, 1, () => {
        path(`M0 -8.5V8.5H${w}V-8.5Z`, '#efb36b', ink, 1.1);
        if (Math.abs(w) > 4) local(w / 2, 0.2, 0.36, () => path('M0 5C-10 -2 -5 -9 0 -4C5 -9 10 -2 0 5Z', '#c93a48'));
      });
    }
    if (open > 0) {
      const call = (u - 0.7) / CALL_SECONDS, k = call >= 0 && call < n ? max(0, sin(call % 1 * PI)) : 0, out = span(u, 0.28, 0.62) * (1 - span(u, length - 0.62, length - 0.3));
      ctx.save(); ctx.beginPath();
      if (out < 0.55) ctx.rect(-7.6, -8, 15.2, 16); else ctx.rect(-40, -34, 80, 42);
      ctx.clip();
      if (out > 0.03) local(-3 * out, 3 + 12 * (1 - out) - k * 2, 1.12, () => bird(k, !calling && u < 1.1 || night && k < 0.2));
      ctx.restore();
      if (k > 0.05) for (let i = 0; i < 2; i++) alpha(k, () => note(-26 - i * 10 - k * 3, -10 - i * 7 - k * 4));
    }
    path('M-11 -8L0 -14L11 -8', null, ink, 4.6);
    path('M-11 -8L0 -14L11 -8', null, '#fff7ee', 2.8);
    function bird(k: number, sleepy: boolean) {
      line('#caa06a', 2.2, 4, 4, 4, 8);
      oval(1, -2, 8, 7, blue, 0, ink, 1.2);
      oval(-1, 0.6, 5, 4, '#ffe7c6');
      poly('#2f59b3', 3, -4, 11, -5, 6, 2);
      oval(-3, -9, 5.8, 5.4, blue, 0, ink, 1.2);
      if (sleepy) path('M-6.4 -9.6q1.6 1.5 3.2 0', null, ink, 1.1); else { dot(-5, -10, 1.8, '#fff'); dot(-5.3, -10, 1, ink); }
      poly('#ffb52e', -8, -10 - k * 1.8, -14.5, -9 - k * 3, -8, -8);
      poly('#e8871e', -8, -8, -13.5, -7.6 + k * 2.6, -8, -6.2 + k * 1.4);
      if (night) { path('M-8.4 -12Q-4 -19 3 -13Q8 -13 10 -7Q5 -10 2.6 -10.6Q-4 -12.6 -8.4 -12Z', '#ef4b5d', ink, 1); dot(10, -6.6, 2, '#fff7ee'); }
      else for (const q of [-1, 1]) line('#2f59b3', 1.5, -2.4, -14, -2.4 + q * 2.4, -18.4);
    }
  }

  function chameleon(clock: number) {
    const own = night ? '#4fae5a' : '#79cf3f', skin = mix(shown.from ?? own, shown.to ?? own, ease(shown.tint / TINT_TICKS)), dark = mix(skin, '#17324a', 0.38), light = mix(skin, '#fff7c0', 0.5);
    const tap = shown.tap < 0 || still ? 99 : seconds(shown.tap), party = answered ? 1 : hold(tap, 0, 3.4, 0.4), flies = tap < 2.6, reach = flies ? 52 * hold(tap, 1.25, 1.7, 0.16) : 0;
    // From here x runs along the branch, up and to the right.
    local(0, 0, 1.22, () => {
      path(TAIL, null, ink, 5.4); path(TAIL, null, skin, 3.5);
      for (const q of [-9, 7]) for (const [colour, w] of [[ink, 5], [dark, 3]] as const) line(colour, w, q, -4, q + 2, 3, q - 1, 5);
      path(CHAMELEON, skin, ink, 1.4);
      ctx.save(); ctx.clip(new Path2D(CHAMELEON));
      const bars = ['#ff5d73', '#ffc637', '#4bd9c7', '#8b7bff', '#ff8a2b'];
      for (let i = 0; i < 5; i++) alpha(party ? 0.35 + 0.65 * party : 1, () => line(party > 0.1 ? bars[(i + floor(clock * 3)) % 5]! : dark, party > 0.1 ? 4.6 : 2.4, -10 + i * 5.4, -18, -12 + i * 5.4, -6));
      path('M-15 -3Q0 -7 15 -4L14 3H-15Z', light);
      ctx.restore();
      for (let i = 0; i < 5; i++) poly(dark, -9 + i * 4, -15.8 - (i > 0 && i < 4 ? 1 : 0), -7 + i * 4, -19.6, -5 + i * 4, -16);
      local(15, -11, 1, () => {
        if (reach > 1) {
          line('#8d2b4e', 3.2, 8, 2, 8 + reach, -1); line('#ff8fa8', 2, 8, 2, 8 + reach, -1);
          oval(8 + reach, -1, 3.2, 2.6, '#ff8fa8', 0, '#8d2b4e', 0.9);
        }
        path('M-6 5Q-9 -11 0 -13Q4 -6 14 0Q16 4 9 6Q1 9 -6 5Z', skin, ink, 1.4);
        path('M4 3.4Q9 4.4 13 2.4', null, ink, 1.1);
        const look = still || tap < 1.7 ? 0 : clock * 1.3, ex = 2.6 + cos(look) * 1.9, ey = -2.4 + sin(look * 1.7) * 1.7;
        oval(2.6, -2.4, 4.8, 4.8, light, 0, ink, 1.1);
        dot(ex, ey, 1.7, ink); dot(ex + 0.6, ey - 0.6, 0.5, '#fff');
      });
    }, -0.38);
    if (tap < 1.5) {
      const calm = 1 - span(tap, 0.8, 1.2), x = 74 - 14 * span(tap, 0, 1.2) + sin(tap * 9) * 4 * calm, y = -35 + cos(tap * 7) * 5 * calm;
      dot(x, y, 2, ink);
      for (const s of [-1, 1]) oval(x + s * 2.4, y - 2.4, 2.4, 1.3, '#ffffffcc', s * sin(tap * 60) * 0.6);
    }
  }

  function dragon() {
    if (shown.turn < 0) return;
    // `own` is the time on the water; a tap skips the rest of the swim. The dive ends the turn, also when that ends early, and nothing comes up after it began.
    const t = seconds(shown.turn), stop = seconds(shown.stop), dive = seconds(shown.end) - DRAGON_DIVE, grown = min(t, dive), own = grown < stop ? grown : max(stop, grown - DRAGON_UP + stop);
    const rise = span(grown, DRAGON_UP, 6.5) * (1 - span(t, dive, dive + 1.1)), show = span(own, 0, 0.9) * (1 - span(t, dive + 1.1, dive + 1.5));
    const skin = night ? '#3fa99a' : '#36b795', dark = night ? '#23667a' : '#1f8579', pale = '#e9f7b6', h = 43 * rise, lean = sin(t * 1.3) * 1.2 * rise;
    const ring = (x: number, w: number, a = 0.75) => alpha(a * show, () => oval(x, 1.4, w, 2.6, null, 0, night ? '#bfe4ff' : '#f4ffff', 1.3));
    ctx.save(); ctx.beginPath(); ctx.rect(-80, -90, 160, 91); ctx.clip();
    for (const i of [0, 1]) {
      const x = -26 - i * 22, up = (9 - 2 * i) * span(own, 1.6, 2.8) * (1 - span(t, dive, dive + 0.8)) * (0.75 + 0.25 * sin(t * 2.6 - i * 1.3));
      if (up < 0.3) continue;
      oval(x, 2, 10.5 - i * 1.5, up + 2, skin, 0, ink, 1.3);
      for (const q of [-4, 0, 4]) { const y = Math.abs(q) / 2 - up; poly('#ffb84d', x + q - 2, y + 1, x + q, y - 4, x + q + 2, y + 1); }
    }
    if (h > 0.5) {
      path(`M-8 4C-9 ${-h * 0.4} ${lean - 5} ${-h * 0.6} ${lean - 5} ${6 - h}H${6 + lean}C${7 + lean} ${-h * 0.6} 10 ${-h * 0.4} 9 4Z`, skin, ink, 1.4);
      for (let y = 8; y < h - 8; y += 8) line(pale, 2.2, -3, -y, 4, -y);
      const look = t < 8 ? sin((t - 6.5) * 2) * 2.2 * span(t, 6.5, 6.9) : 0;
      local(lean, -h, 1.1, () => {
        for (const s of [-1, 1]) path(`M${s * 8} 0q${s * 8} -5 ${s * 9} 3q0 3 ${-s * 8} 1Z`, '#ffb84d', ink, 1);
        oval(0, 1, 10, 8, skin, 0, ink, 1.4); oval(look * 0.4, 5.4, 8, 5, pale, 0, ink, 1);
        for (const s of [-1, 1]) {
          if (s > 0 && t > 8.6 && t < 9.1) path('M2 -1q2 -2 4 0', null, ink, 1.3);
          else { dot(s * 4, -1.4, 2.7, '#fff'); dot(s * 4 + look * 0.5, -1.2, 1.5, ink); }
          dot(s * 2 + look * 0.4, 3.6, 0.7, dark);
          alpha(span(t, 7.8, 8.4) * 0.85, () => oval(s * 7, 3.6, 2.4, 1.5, '#ff8d9d'));
        }
        path(`M${look * 0.4 - 3} 7q3 2.4 6 0`, null, ink, 1.2);
      });
    }
    ctx.restore();
    // The lily is the hat.
    alpha(show, () => local(lean, -h - 11.6 * rise + sin(t * 2) * 0.7 * (1 - rise), 1.12, () => {
      oval(0, 1.6, 13, 3.6, '#1c6a55'); oval(0, 0, 13, 3.6, night ? '#4fa768' : '#6fce62', 0, ink, 1.2); line(ink, 1, 1, 0.4, 11, 2.2);
      for (const a of [-1, -0.5, 0, 0.5, 1]) oval(a * 5, Math.abs(a) * 1.5 - 4.4, 2.3, 4.8, a % 1 ? '#ff9fc0' : '#ffc7da', a * 0.85, '#a8406d', 0.7);
      dot(0, -3, 1.7, '#ffd75a');
    }));
    ring(0, rise < 0.5 ? 16 + sin(t * 3) : 17 + 2 * sin(t * 4));
    for (const i of [0, 1]) if (own > 2.4 && t < dive + 0.4) ring(-26 - i * 22, 13 - i * 2, 0.5);
    for (let i = 0; i < 6; i++) {
      const u = (t - (t > dive ? dive : 4.6)) * 1.1 - i * 0.13, r = 1.2 + i % 3 * 0.7;
      if (u > 0 && u < 1) alpha((1 - u) * show, () => oval(i * 4 - 9, -u * 9, r, r, '#ffffff55', 0, '#f4ffff', 0.9));
    }
  }

  const CATCHES = [
    () => { path('M-5 -8H3V1Q10 1 10 6V8H-5Z', '#8a5a3a', ink, 1.3); rect(-6, 7, 17, 2.6, '#4d3328', 1); line('#ffd98a', 1.3, -3, -3, 2, -3); },
    () => { oval(0, 3, 8.6, 5.8, '#ffd23f', 0, ink, 1.2); oval(5, -4, 5, 4.8, '#ffd23f', 0, ink, 1.2); poly('#ff8a2b', 9, -5, 14.5, -3.4, 9, -1.8); dot(6.4, -5, 1.1, ink); path('M-4 2q4 4 7 0', null, '#d99a1a', 1.3); },
    (u: number) => local(0, 2, 1, () => { poly('#ff8a5c', -5, 0, -11, -5, -10, 5); oval(0, 0, 7, 4.2, '#ff8a5c', 0, ink, 1.2); dot(3.4, -1, 1.2, ink); }, sin(u * 22) * 0.35 - 1.3),
    () => { path('M-4 -8H4V3Q11 5 9 10Q2 12 -4 7Z', '#ff6b7f', ink, 1.2); for (const y of [-5, -1, 3]) line('#fff', 1.8, -3, y, 3.4, y); },
  ];
  /** A wobble in work clothes, 34 pixels high. */
  function wobble(skin: string, cloth: string, look: number, blink: boolean) {
    path('M-11 -9C-11 -17 -8 -18 -8 -26C-8 -33 8 -33 8 -26C8 -18 11 -17 11 -9C11 3 -11 3 -11 -9Z', skin, ink, 1.3);
    path('M-10.4 -10C-4 -14 4 -14 10.4 -10C10.4 1.6 -10.4 1.6 -10.4 -10Z', cloth);
    for (const q of [-3.2, 3.2]) if (blink) path(`M${q + look - 1.7} -23q1.7 -1.8 3.4 0`, null, ink, 1.1); else { dot(q + look * 0.6, -23.4, 2.3, '#fff'); dot(q + look, -23.2, 1.25, ink); }
  }
  function keeper(clock: number) {
    const t = still ? 1 : clock, tapped = shown.tap >= 0, turn = seconds(shown.turn) - KEEPER_BITE, busy = tapped || shown.turn >= 0;
    const u = answered ? 2 : tapped ? seconds(shown.tap) : turn, end = tapped ? ARENA_EXTRAS.cove!.tapSeconds : seconds(shown.end) - KEEPER_BITE, back = end - KEEPER_THROW;
    const active = busy && u >= 0, up = active ? span(min(u, back), 0.15, 1) * (1 - span(u, back, back + 0.55)) : 0;
    const dip = 25 + (busy && !active ? 3 * hold(u, -KEEPER_BITE, 0.1, 0.12) : 0), tipX = 34 - 7 * up, tipY = dip * 0.6 - 46 - 7 * up;
    const x = 37 - 16 * up + sin(u * 5) * 1.6 * up, y = 25 - 40 * up;
    if (night) { glow(-20, -7, 30, '#ffcf6699'); rect(-23.5, -13, 7, 10, '#ffe28a', 2, ink, 1.2); path('M-23 -13q3 -6 6 0', null, ink, 1.2); }
    else { path('M-25 -9L-16 -9L-17.5 -1H-23.5Z', '#5aa7e0', ink, 1.2); path('M-25 -9q4.5 -9 9 0', null, ink, 1); }
    local(0, 0, 0.86, () => {
      oval(9, -2, 7, 3.4, '#24507f', 0, ink, 1.2); oval(15, -1, 3.6, 2.6, '#e9b23c', 0, ink, 1.1);
      wobble('#f0b48a', '#2d6ccb', active && u < back + 0.2 ? 1.3 : 1, t % 4 < 0.15);
      path('M-7.4 -20Q-6 -10 0 -9.6Q6 -10 7.4 -20Q3 -16.6 0 -17.2Q-3 -16.6 -7.4 -20Z', '#fbfbff', ink, 1);
      path('M-9 -28Q-8 -36 0 -36Q8 -36 9 -28Z', '#2d6ccb', ink, 1.2); path('M-10 -28H13Q12 -25.6 6 -26H-10Z', '#1f3c78', ink, 1); dot(0, -32, 1.7, '#ffd04a');
    });
    line(ink, 3, 7, -11, tipX, tipY); line('#c98b4c', 1.6, 7, -11, tipX, tipY); dot(8, -11.4, 2.8, '#2d6ccb');
    path(`M${tipX} ${tipY}Q${(tipX + x) / 2 + 3 * (1 - up)} ${(tipY + y) / 2} ${x} ${y - (up > 0.05 ? 8 : 3)}`, null, night ? '#e5edff' : '#fff', 0.9);
    if (up > 0.05) local(x, y, 1.02, () => CATCHES[shown.turns % 4]!(u), sin(u * 4) * 0.13 * up);
    else { const bob = dip - 1 + sin(t * 2.4) * 0.7; oval(37, bob, 2.8, 3.4, '#ef4b3c', 0, ink, 1); rect(34.5, bob - 0.2, 5, 1.5, '#fff'); }
    const splash = !active || back < 0 ? -1 : u < 0.6 ? u / 0.6 : (u - back - 0.4) / 0.7;
    if (splash >= 0 && splash < 1) alpha(1 - splash, () => {
      oval(37, 26, 5 + 13 * splash, 1.6 + 2.6 * splash, null, 0, '#f4ffff', 1.5);
      for (let i = -2; i < 3; i++) dot(37 + i * 4.4 * (1 + splash), 25 - sin(splash * PI) * (9 + i % 2 * 5), 1.4, '#f4ffff');
    });
    alpha(0.7, () => oval(37, 27, 6 + sin(t * 2.4), 1.5, null, 0, '#f4ffff', 1));
  }

  function note(x: number, y: number) {
    const tone = night ? '#fff3c4' : '#5c2a4f';
    oval(x, y, 2.4, 1.8, tone, -0.4);
    path(`M${x + 2} ${y}V${y - 8}q3.4 1 3.4 4`, null, tone, 1.2);
  }
  /** Where the bird is alone, and which way it looks. It walks out, stops and walks back; an early end sends it back from where it is. */
  function birdAlone() {
    const t = seconds(shown.turn), leave = seconds(shown.end) - BIRD_LEAVE;
    return { t, leave, out: (reach + 26) * span(min(t, leave), 0, 3.2) - 26, back: (reach + 40) * span(t, leave, leave + 3), walks: t < min(3.2, leave) || (t > leave && t < leave + 3), face: t > min(3.2, leave) ? -1 : 1 };
  }
  /** The sweeper pushes the broom along the strip, sees the footprints of the bird behind them and walks back over them. `end` is their farthest point. */
  function sweep() {
    const t = seconds(shown.call), end = min(128, pole / px - 34);
    return { t, end, x: (end + 30) * span(t, 0, 3.1) - 30 - (end + 42) * span(t, 6.6, 9.6), bird: t < 4.6 ? (end - 10) * span(t, 0.9, 4.1) - 26 : end - 36 - (end - 3) * span(t, 6.4, 9.4) };
  }
  function prints(from: number, to: number) {
    for (let i = 0, x = -22; x < to; x = -22 + ++i * 9) if (x > from) { const y = i % 2 ? 3 : -2; line('#96683c', 1.1, x - 2, y - 2, x + 1, y, x - 2, y + 2); line('#96683c', 1.1, x - 3, y, x + 1, y); }
  }
  function bird(x: number, t: number, walks: boolean, face: number, sings: number) {
    const hop = (walks ? Math.abs(sin(t * 9)) * 3.5 : 0) + (shown.tap < 0 ? 0 : Math.abs(sin(seconds(shown.tap) / 1.4 * PI * 2)) * 7);
    local(x, -hop, 1.15, () => {
      oval(0, 2.2 + hop, 7, 1.3, '#29134030'); for (const s of [-1.6, 1.6]) line('#e5802e', 1.2, s, -1, s, 2);
      oval(-face, -5, 6.4, 4.8, '#fbfbff', -0.2 * face, ink, 1.1); poly('#9aa6cf', -3 * face, -6, -10 * face, -6.5, -4 * face, -2.4);
      oval(4 * face, -10, 3.7, 3.7, '#fbfbff', 0, ink, 1); dot(5 * face, -10.8, 0.9, ink); poly('#ffab33', 7 * face, -10.8, 11.4 * face, -9.6, 7 * face, -8.6);
    });
    if (sings > 0 && sings < 1.6) { const u = sings * 0.9 % 1; alpha(sin(u * PI), () => note(x - 10 - u * 5, -18 - u * 9)); }
  }
  function sweeper() {
    if (still) return;
    if (shown.turn >= 0) {
      const { t, leave, out, back, walks, face } = birdAlone();
      alpha(1 - span(t, leave + 3, leave + BIRD_LEAVE), () => prints(-99, out - 4));
      if (t < leave + 3) bird(out - back, t, walks, face, t - 3.6);
    } else if (shown.call >= 0 && strip) {
      const { t, end, x, bird: at } = sweep(), face = t > 4.1 ? -1 : 1, moving = (t < 3.1 || t > 6.6) && t < 9.7, fade = 1 - span(t, 10, 11.5), swept = t > 6.6 ? end : x + 8;
      alpha(0.75 * fade, () => { if (swept > -20) for (let i = 0; i < 4; i++) line(night ? '#f7dcae' : '#fff3c4', 1.3, -20, i * 4 - 3, swept, i * 4 - 3); });
      local(0, 3, 1, () => { prints(-99, min(t < 4.6 ? at - 4 : end - 36, t > 6.6 ? x - 12 : 999)); if (t < 9.6) bird(at, t, (t > 0.9 && t < 4.1) || t > 6.4, face, t - 4.7); });
      const step = moving ? Math.abs(sin(t * 7)) * 1.6 : 0, broom = face * (20 + (moving ? sin(t * 7) * 2 : 0));
      local(x, 0, 1.12, () => {
        oval(0, 1, 12, 2.4, '#29134033');
        local(0, -step, 0.98, () => { wobble('#7ccf6e', '#4ea857', t > 4.1 && t < 6.6 ? -1.6 : face * 1.4, t > 3.2 && t < 4); path(t > 4.4 && t < 6.6 ? 'M-2.6 -17.4q2.6 -2.6 5.2 0' : 'M-2.6 -19q2.6 2.6 5.2 0', null, ink, 1.1); });
        local(0, -30 - step - (shown.tap < 0 ? 0 : sin(seconds(shown.tap) / 1.4 * PI) * 8), 1, () => { path('M-8 0Q-8 -7 0 -7Q8 -7 8 0Z', '#ef503c', ink, 1.2); path(`M${face * 2} 0Q${face * 12} -1 ${face * 13} 2Q${face * 8} 2 ${face * 2} 1Z`, '#b9342b', ink, 1); });
        line(ink, 3.6, face * 2, -15 - step, broom, 0); line('#c98b4c', 2, face * 2, -15 - step, broom, 0);
        local(broom, 0, 1, () => { rect(-7, -3, 14, 4, '#8c5a35', 1.5, ink, 1); for (let i = -3; i < 4; i++) line('#f0c469', 1.3, i * 2, 1, i * 2 + face, 5); });
        dot(face * 7, -12.5 - step, 2.7, '#7ccf6e');
      });
      if (t > 4.2 && t < 5.2) alpha(hold(t, 4.2, 5.2, 0.15), () => { rect(x - 1.6, -56, 3.2, 9, '#fff', 1.5, ink, 1); oval(x, -43.5, 1.9, 1.9, '#fff', 0, ink, 1); });
    }
  }

  const FIGURES: Record<ArenaExtraId, (clock: number) => void> = { cat, flower, dogs, cuckoo, chameleon, dragon, keeper, sweeper };
  /** Foot of the figure in the art, and how far above it the middle of the tap spot is. */
  function place(): { x: number; y: number; up: number } {
    switch (id) {
      case 'cat': return { x: catX(), y: 145, up: 12 };
      case 'dogs': return { x: DOGS[0].x, y: DOGS[0].y, up: 14 };
      case 'cuckoo': return { x: 833, y: 372, up: 0 };
      case 'chameleon': return { x: 107, y: 242, up: 8 };
      case 'dragon': return { x: dragonX + (15 * min(seconds(shown.turn), seconds(shown.stop)) - 15 * DRAGON_UP) * px, y: 425, up: 10 };
      case 'keeper': return { x: keeperX, y: 402, up: 13 };
      case 'sweeper': return { x: 0, y: sand, up: 0 };
      default: return { x: flowerX(sceneScale), y: 448, up: 21 };
    }
  }
  return {
    /** `extra` null: at rest. With reduced motion (`reduced`) the figure stands still and shows only what the match or a tap changed. */
    draw(clock: number, extra: ArenaExtra | null | undefined, reduced: boolean) {
      if (!id) return;
      shown = extra?.id === id ? extra : extraAtRest(id);
      still = reduced; answered = still && shown.tap >= 0;
      const { x, y } = place();
      local(x, y, SIZE / sceneScale, () => FIGURES[id](clock), 0, SIZE);
    },
    /** The figure under a tap in art coordinates; `viewScale` is CSS pixels per world unit. */
    hit(x: number, y: number, viewScale: number): { id: ArenaExtraId; part: number } | null {
      if (!id) return null;
      if (id === 'dogs') {
        // Only a dog that looks out can be tapped; the nearest one counts.
        const near = pack.map((dog, part) => ({ part, up: dogUp(part), away: Math.hypot((x - dog.x) * sceneScale, y - dog.y + 14 * SIZE) }))
          .filter(dog => dog.up > 0.3 && dog.away < DOG_RADIUS / viewScale).sort((a, b) => a.away - b.away)[0];
        return near ? { id, part: near.part } : null;
      }
      if (id === 'dragon' && (shown.turn < 0 || shown.turn >= shown.stop)) return null;   // only the lily, before the dragon comes up
      if (id === 'sweeper') {
        // The bird when it is out alone, else the sweeper.
        const alone = shown.turn >= 0, b = alone && birdAlone(), foot = b ? b.out - b.back : shown.call >= 0 && strip ? sweep().x : NaN;
        return Math.hypot(x * sceneScale - foot * SIZE, y - sand + (alone ? 6 : 19) * SIZE) < TAP_RADIUS / viewScale ? { id, part: 0 } : null;
      }
      const at = place();
      return Math.hypot((x - at.x) * sceneScale, y - at.y + at.up * SIZE) < TAP_RADIUS / viewScale ? { id, part: 0 } : null;
    },
  };
}
