import type { Arena } from '../../config/arenas';
import { ARENA_EXTRAS, CAT_HOP_SECONDS, CAT_WALK, EXTRA_TICKS_PER_SECOND, extraAtRest, type ArenaExtra } from '../../config/arena-extras';
import { brushes } from './brushes';

const { sin, cos, PI, min, max, floor } = Math;
/** The figures are drawn in pixels of a 844 x 390 phone, where one world unit has 0.65 of them. */
const SIZE = 1 / 0.65;
/** Radius of the tap spot in CSS pixels. */
const TAP_RADIUS = 24;
const clamp = (v: number, a = 0, b = 1) => min(b, max(a, v));
const ease = (v: number) => { v = clamp(v); return v * v * (3 - 2 * v); };
const span = (t: number, a: number, b: number) => ease((t - a) / (b - a));
/** 0, 1 and 0 again between a and b, with ramps of `r` seconds. */
const hold = (t: number, a: number, b: number, r: number) => min(span(t, a, a + r), 1 - span(t, b - r, b));
const ink = '#1d2340';

/**
 * The small figure of one arena (#2943). It stands in the art, whose width follows the screen, but keeps its own proportions:
 * `sceneScale` is that stretch. All of it lies behind the net, the players and the ball.
 */
export function extraPainter(ctx: CanvasRenderingContext2D, arena: Arena, night: boolean, sceneScale: number) {
  const { local, alpha, rect, oval, dot, path, poly, line, glow, star } = brushes(ctx);
  const id = ARENA_EXTRAS[arena]?.id;
  let shown = extraAtRest(id ?? 'cat'), still = true;

  /** Both ends of the walk on the left roof, which reaches x = 91. On a narrow screen the art shrinks and the cat does not. */
  const roof = [max(24, 20 * SIZE / sceneScale), min(69, 91 - 14 * SIZE / sceneScale)] as const;
  /** The flower stands left of the flag pole where the screen has room for that. The poles are 400 world units from the middle. */
  const bell = 21 * SIZE, beforePole = 500 * sceneScale - 400 - bell, flowerX = (beforePole < bell ? 59 * sceneScale : min(59 * sceneScale, beforePole)) / sceneScale;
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

  /** Foot of the figure in the art, and how far above it the middle of the tap spot is. */
  function place(): { x: number; y: number; up: number } {
    return id === 'cat' ? { x: catX(), y: 145, up: 12 } : { x: flowerX, y: 448, up: 21 };
  }
  return {
    /** `extra` null: at rest. With reduced motion (`reduced`) the figure stands still and shows only what the match or a tap changed. */
    draw(clock: number, extra: ArenaExtra | null | undefined, reduced: boolean) {
      if (!id) return;
      shown = extra?.id === id ? extra : extraAtRest(id);
      still = reduced; answered = still && shown.tap >= 0;
      const { x, y } = place();
      local(x, y, SIZE / sceneScale, () => (id === 'cat' ? cat : flower)(clock), 0, SIZE);
    },
    /** The figure under a tap in art coordinates; `viewScale` is CSS pixels per world unit. */
    hit(x: number, y: number, viewScale: number) {
      if (!id) return null;
      const at = place();
      return Math.hypot((x - at.x) * sceneScale, y - at.y + at.up * SIZE) < TAP_RADIUS / viewScale ? id : null;
    },
  };
}
