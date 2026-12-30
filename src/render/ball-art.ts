import type { BallId } from '../config/balls';
import type { BallStyle } from './ball-styles';
import { dot, line, paint, polygon } from './drawing-primitives';

/** The balls of #2938. All coordinates are for a ball of radius 28; `ball` scales them to the drawn radius. */
type Ctx = CanvasRenderingContext2D;
const INK = '#1d2340', TAU = Math.PI * 2;

const ball = (art: (ctx: Ctx) => void) => (ctx: Ctx, radius: number): void => {
  ctx.save(); ctx.scale(radius / 28, radius / 28); ctx.lineCap = ctx.lineJoin = 'round';
  art(ctx); ctx.restore();
};
/** Parsed once on first draw: a ball is drawn every frame, and Node has no `Path2D` at import. */
const paths = new Map<string, Path2D>();
function path(ctx: Ctx, d: string, fill: string | null, edge?: string, width = 1.6): void {
  let p = paths.get(d);
  if (!p) paths.set(d, p = new Path2D(d));
  if (fill) { ctx.fillStyle = fill; ctx.fill(p); }
  if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = width; ctx.stroke(p); }
}
function oval(ctx: Ctx, x: number, y: number, rx: number, ry: number, angle: number, fill: string, edge?: string, width?: number): void {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, angle, 0, TAU); paint(ctx, fill, edge, width);
}
function ring(ctx: Ctx, r: number, edge: string, width: number): void {
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.strokeStyle = edge; ctx.lineWidth = width; ctx.stroke();
}
/** Draws `art` `n` times, evenly turned around the middle. */
function spin(ctx: Ctx, n: number, art: (i: number) => void): void {
  for (let i = 0; i < n; i++) { ctx.save(); ctx.rotate(i * TAU / n); art(i); ctx.restore(); }
}
function at(ctx: Ctx, x: number, y: number, angle: number, scale: number, art: () => void): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.scale(scale, scale); art(); ctx.restore();
}
const hexagon = (x: number, y: number, r: number, turn = 0): number[] =>
  Array.from({ length: 6 }, (_, i) => [x + Math.cos(i * TAU / 6 + turn) * r, y + Math.sin(i * TAU / 6 + turn) * r]).flat();

/** Point at the bottom, middle at 0/0. */
const HEART = 'M0 7C-9 0-8-7-3.6-7C-1.4-7 0-5.4 0-4C0-5.4 1.4-7 3.6-7C8-7 9 0 0 7Z';
const HAY_SPIRAL = 'M0 0' + Array.from({ length: 84 }, (_, i) => `L${(Math.cos(i * 0.25) * i * 0.29).toFixed(1)} ${(Math.sin(i * 0.25) * i * 0.29).toFixed(1)}`).join('');

export const BALL_ART = {
  'ball:hearts': { draw: ball(ctx => {                       // Love Hearts: one big heart, six small ones around it
    dot(ctx, 0, 0, 29, '#ffd9e6'); ring(ctx, 27, '#b3154f', 2);
    at(ctx, 0, 1, 0, 1.75, () => path(ctx, HEART, '#ff2f6d', INK, 1));
    spin(ctx, 6, i => at(ctx, 0, -20.6, 0, i % 2 ? 0.62 : 0.78, () => path(ctx, HEART, i % 2 ? '#c2185b' : '#ff7aa8')));
    path(ctx, 'M-7.6-6.4Q-10-3-8 1', null, '#ffc7da', 2.2);
  }) },
  'ball:fireworks': { draw: ball(ctx => {                    // Fireworks: three bursts in different sizes and colours on a night sky
    dot(ctx, 0, 0, 29, '#98a2ff'); dot(ctx, 0, 0, 25, '#2a3296');
    for (const [x, y, n, r, a, b] of [[-6, -7, 12, 15, '#ffd23f', '#ff8a3d'], [13, 10, 9, 10, '#ff6bb0', '#ffc2e0'], [-11, 16, 8, 7, '#5ff0c8', '#ffffff']] as const) {
      at(ctx, x, y, 0, 1, () => {
        spin(ctx, n, i => { line(ctx, 0, -r * 0.3, 0, -r * 0.72, i % 2 ? a : b, 2); dot(ctx, 0, -r, 1.6, i % 2 ? b : a); });
        dot(ctx, 0, 0, 1.9, '#ffffff');
      });
    }
    for (const [x, y] of [[15, -14], [3, 20], [-22, 4], [20, -4]]) dot(ctx, x, y, 1.1, '#ffffff');
  }) },
  'ball:luckycoin': { draw: ball(ctx => {                    // Lucky Coin: milled gold edge and a four-leaf clover with one stem
    dot(ctx, 0, 0, 29, '#a86a00'); dot(ctx, 0, 0, 26.4, '#ffcf33');
    spin(ctx, 24, () => line(ctx, 0, -23.4, 0, -26, '#a86a00', 1.4));
    dot(ctx, 0, 0, 21, '#ffe37a', '#c98a0c', 1.6);
    path(ctx, 'M1 2Q5 11 13 16', null, '#14693a', 4.2);
    spin(ctx, 4, () => at(ctx, 0, -8.4, 0, 1.12, () => path(ctx, HEART, '#2fb35c', '#14693a', 1.3)));
  }) },
  'ball:sushi': { draw: ball(ctx => {                        // Sushi Roll: seaweed, rice, and a large filling of salmon, avocado and egg
    dot(ctx, 0, 0, 29, '#3f8a68'); dot(ctx, 0, 0, 26.4, '#17382f'); dot(ctx, 0, 0, 23.2, '#fffdf4');
    for (let i = 0; i < 22; i++) { const a = i * 2.4, r = 17 + (i * 2.3) % 5; oval(ctx, Math.cos(a) * r, Math.sin(a) * r, 2.6, 1.4, a + 1, '#e6e0cd'); }
    ctx.scale(1.22, 1.22); dot(ctx, 0, 0, 13, '#17382f');
    ctx.beginPath(); ctx.arc(0, 0, 11.4, 0, TAU); ctx.clip();
    ctx.fillStyle = '#ff7d52'; ctx.fillRect(-12, -12, 24, 12.5);
    ctx.fillStyle = '#7fd04a'; ctx.fillRect(-12, 0.5, 12, 12);
    ctx.fillStyle = '#ffd23f'; ctx.fillRect(0, 0.5, 12, 12);
    path(ctx, 'M-11-12Q-6-6-10 0M-4-12Q1-6-3 0M3-12Q8-6 4 0', null, '#ffc2a4', 1.8);
    path(ctx, 'M-12 .5H12M0 .5V12', null, '#17382f', 1.8);
  }) },
  'ball:dragonfruit': { draw: ball(ctx => {                  // Dragon Fruit: pink skin with green tips, white flesh with black seeds
    dot(ctx, 0, 0, 29, '#e0218a');
    spin(ctx, 9, () => polygon(ctx, [-3.6, -23, 0, -30, 3.6, -23], '#8fd14f'));
    dot(ctx, 0, 0, 22.5, '#ff8cc6'); dot(ctx, 0, 0, 20.5, '#fffaf4');
    for (let i = 1; i < 34; i++) { const a = i * 2.39996, r = 3.35 * Math.sqrt(i); oval(ctx, Math.cos(a) * r, Math.sin(a) * r, 1.5, 1, a, INK); }
  }) },
  'ball:lollipop': { draw: ball(ctx => {                     // Lollipop: candy stripes curling out from the middle
    dot(ctx, 0, 0, 29, '#fff6f3');
    spin(ctx, 6, i => path(ctx, 'M0 0C12-3 22 6 17 29L32 20C32 8 20-9 0 0Z', ['#ff4f7b', '#ffb52e', '#32bfb5'][i % 3], INK, 1));
    dot(ctx, 0, 0, 3.4, '#fff6f3', INK, 1.2); ring(ctx, 27, INK, 2);
  }) },
  'ball:stitched': { draw: ball(ctx => {                     // Stitched Ball: cream leather, two red seams; the dark red rim holds it on snow and pale skies
    dot(ctx, 0, 0, 29, '#fff6e4');
    for (const side of [-1, 1]) {
      ctx.save(); ctx.scale(side, 1); dot(ctx, 31, 0, 20, '#f2d7a6', '#d3222f', 2.6);
      for (let k = -4; k <= 4; k++) {
        const a = k * 0.25, x = 31 - Math.cos(a) * 20, y = -Math.sin(a) * 20;
        ctx.beginPath(); ctx.moveTo(x - 4.4, y - 2.6 - a); ctx.lineTo(x, y); ctx.lineTo(x + 3.8, y - 2.6 - a);
        ctx.strokeStyle = '#d3222f'; ctx.lineWidth = 2.2; ctx.stroke();
      }
      ctx.restore();
    }
    ring(ctx, 26.8, '#8f1f2b', 2.6);
  }) },
  'ball:bowling': { draw: ball(ctx => {                      // Bowling Ball: bright purple waves, three finger holes on one side
    dot(ctx, 0, 0, 29, '#7a35d6');
    path(ctx, 'M-30-6C-16-20-4 2 8-10S24-26 32-14L30 2C18-8 10 8-4 4S-20 10-30 8Z', '#b06bff');
    path(ctx, 'M-26 14C-12 6-2 22 12 14S26 8 32 12L20 30H-14Z', '#5120a8');
    path(ctx, 'M-22 4C-10-4 0 10 12 2S24-4 28-2', null, '#f0cfff', 1.7);
    for (const [x, y, r] of [[-5, -14, 4.2], [7, -14, 4.2], [1.5, -3, 4.8]]) dot(ctx, x, y, r, INK, '#e7c4ff', 1.4);
  }) },
  'ball:marble': { draw: ball(ctx => {                       // Glass Marble: pale glass with a blue, red and yellow twist and a few bubbles
    dot(ctx, 0, 0, 29, '#8fdcd6'); dot(ctx, 0, 0, 26, '#dffaf5');
    spin(ctx, 3, i => {
      path(ctx, 'M0 0C4-12 16-20 24-10C20-9 14-6 12 0C9 6 3 5 0 0Z', ['#1277d6', '#ff5a4d', '#ffc928'][i], INK, 1.2);
      path(ctx, 'M4-3C8-10 14-13 19-11', null, '#ffffffb0', 1.8);
    });
    for (const [x, y, r] of [[-3, -20, 1.8], [18, 14, 2.2], [-19, 9, 1.5], [6, 21, 1.3]]) dot(ctx, x, y, r, '#ffffff', '#5bbdb8', 0.9);
  }) },
  'ball:vinyl': { draw: ball(ctx => {                        // Vinyl Record: the light rim keeps it visible at night; two light rays and a two-colour label show the turn
    dot(ctx, 0, 0, 29, '#c3cbf5'); dot(ctx, 0, 0, 24.8, '#262b4d');
    for (const r of [22.4, 19.6]) ring(ctx, r, '#59618f', 1);
    spin(ctx, 2, () => path(ctx, 'M0 0L-8-23.4A24.8 24.8 0 0 1 8-23.4Z', '#b9c3f59c'));
    dot(ctx, 0, 0, 14.6, '#ff5638', INK, 1); path(ctx, 'M-14 0A14 14 0 0 0 14 0Z', '#ffd23f');
    path(ctx, 'M-7.6 5.4H7.6M-5 9H5', null, INK, 1.7); dot(ctx, 0, 0, 2.8, '#ffffff', INK, 1);
  }) },
  'ball:yarn': { draw: ball(ctx => {                         // Ball of Yarn: wool wound in three directions, with a loose end
    dot(ctx, 0, 0, 29, '#ff6fa3');
    for (const [turn, y, light, dark] of [[0.2, -13, '#ffa6c6', '#d93c78'], [1.35, -4, '#ffc3d8', '#e14c86'], [2.5, 6, '#ffa6c6', '#d93c78']] as const) {
      at(ctx, 0, 0, turn, 1, () => {
        for (let i = 0; i < 4; i++) { const v = y + i * 4.4; ctx.beginPath(); ctx.moveTo(-30, v); ctx.quadraticCurveTo(0, v - 11, 30, v); ctx.strokeStyle = i % 2 ? light : dark; ctx.lineWidth = 3.2; ctx.stroke(); }
      });
    }
    path(ctx, 'M5 5C14-2 22 6 16 13S4 20 9 27', null, '#fff3f7', 3); ring(ctx, 27, '#8f1d4c', 1.6);
  }) },
  'ball:turtle': { draw: ball(ctx => {                       // Turtle Shell: a hexagon and six plates, one of them with a yellow spot
    dot(ctx, 0, 0, 29, '#f2d06b'); dot(ctx, 0, 0, 24.4, '#2f9e5b', INK, 1.4);
    spin(ctx, 6, i => {
      line(ctx, 11, 0, 24.4, 0, INK, 1.6); line(ctx, 24.4, 0, 28, 0, '#b98a2e', 1.4);
      oval(ctx, 15.2, 8.8, 3.4, 4.6, Math.PI / 6, i === 0 ? '#ffe45c' : i % 2 ? '#7bd87d' : '#56c06c');
    });
    polygon(ctx, hexagon(0, 0, 11), '#7bd87d', INK, 1.6); polygon(ctx, hexagon(0, 0, 6.4), '#b8f09a'); ring(ctx, 27.2, INK, 1.4);
  }) },
  'ball:ladybird': { draw: ball(ctx => {                     // Ladybird: black head with two eyes, red wings with dots
    dot(ctx, 0, 0, 29, '#ff3f3a'); path(ctx, 'M-29-12Q0 0 29-12V-30H-29Z', INK); line(ctx, 0, -8, 0, 29, INK, 2.4);
    for (const side of [-1, 1]) {
      for (const [x, y, r] of [[11, 1, 4.6], [17, 13, 3.6], [7, 17, 4]]) dot(ctx, side * x, y, r, INK);
      dot(ctx, side * 9, -16, 5, '#ffffff'); dot(ctx, side * 8, -15.4, 2.4, INK);
    }
  }) },
  'ball:hedgehog': { overlayExtent: 1.07,
    draw: ball(ctx => {                                      // Sleepy Hedgehog: rolled up, asleep in its own spikes
      dot(ctx, 0, 0, 29, '#8a5a3a');
      for (const [r, n, tone] of [[27, 18, '#5b3826'], [21, 14, '#a8714a'], [15, 10, '#d49a68']] as const) {
        spin(ctx, n, () => polygon(ctx, [-3.6, -r + 7, 0, -r - 3, 3.6, -r + 7], tone));
      }
      oval(ctx, 0, 8, 13.5, 12, 0, '#ffe3bd', INK, 1.3);
      path(ctx, 'M-8 6Q-5.4 9-2.8 6M2.8 6Q5.4 9 8 6', null, INK, 1.7); dot(ctx, 0, 11.6, 2.6, INK);
      path(ctx, 'M-3 16Q0 18 3 16', null, INK, 1.3);
      for (const side of [-1, 1]) dot(ctx, side * 9, 11.6, 2, '#ff9d94');
    }),
    // The tips stick out by 7 %, so the ball still looks as large as it is.
    overlay: ball(ctx => spin(ctx, 18, () => polygon(ctx, [-2.7, -26, 0, -29.9, 2.7, -26], '#5b3826'))) },
  'ball:galaxy': { draw: ball(ctx => {                       // Galaxy: two pink star arms and a bright middle; the light violet rim shows at night
    dot(ctx, 0, 0, 29, '#b592ff'); dot(ctx, 0, 0, 25.2, '#3f2ea8');
    spin(ctx, 2, () => {
      path(ctx, 'M0 0C10-10 22-2 18 12C15 21 4 24-6 21C8 20 14 12 12 5C10-1 4-2 0 0Z', '#ff7ad1');
      path(ctx, 'M3-2C10-6 17 1 14.6 10', null, '#ffd0f0', 1.8);
    });
    dot(ctx, 0, 0, 5.6, '#fff2b0'); dot(ctx, 0, 0, 3, '#ffffff');
    for (const [x, y, r] of [[-15, 4, 1.6], [16, -14, 1.9], [-4, -20, 1.3], [4, 13, 1.2], [21, 6, 1.2], [-20, 12, 1.4]]) {
      at(ctx, x, y, 0, r, () => polygon(ctx, [0, -2, 0.6, -0.6, 2, 0, 0.6, 0.6, 0, 2, -0.6, 0.6, -2, 0, -0.6, -0.6], '#ffffff'));
    }
  }) },
  'ball:ringedplanet': { draw: ball(ctx => {                 // Ringed Planet: the ring stays inside the circle; dark rim and edges for sunset skies
    dot(ctx, 0, 0, 29, '#ffa63a');
    path(ctx, 'M-30-16Q0-8 30-16V-9Q0-1-30-9ZM-30 12Q0 20 30 12V18Q0 26-30 18Z', '#ee6426');
    path(ctx, 'M-28-21Q0-14 28-21', null, '#ffe9b8', 2.8); dot(ctx, 12, -5, 3, '#b8431c');
    at(ctx, 0, 0, -0.38, 1, () => {
      path(ctx, 'M-29-3Q0 12 29-3V6Q0 22-29 6Z', '#8ff0e6', INK, 2.2); path(ctx, 'M-29 1.4Q0 17 29 1.4', null, '#1c8f94', 2);
    });
    ring(ctx, 27, INK, 2.2);
  }) },
  'ball:saucer': { draw: ball(ctx => {                       // Flying Saucer: seen from above, coloured lights and an alien in the dome
    dot(ctx, 0, 0, 29, '#c9d3ea'); ring(ctx, 27, INK, 1.6);
    spin(ctx, 8, () => line(ctx, 0, -13, 0, -27, '#7f8bb3', 1.3));
    spin(ctx, 8, i => { ctx.rotate(Math.PI / 8); dot(ctx, 0, -20.6, 3.5, ['#ff4d71', '#ffd23f', '#35d0a5', '#ffffff'][i % 4], INK, 1.2); });
    dot(ctx, 0, 0, 13, '#7cf08c', INK, 1.6); oval(ctx, 0, 1, 7.6, 8.6, 0, '#2f9e5b');
    for (const side of [-1, 1]) { oval(ctx, side * 3.4, 0, 2.1, 3.4, side * 0.4, '#ffffff'); oval(ctx, side * 3.2, 0.6, 1.1, 1.8, side * 0.4, INK); }
    path(ctx, 'M-2 6.4Q0 7.8 2 6.4', null, '#ffffff', 1.1);
  }) },
  'ball:honeycomb': { draw: ball(ctx => {                    // Honeycomb: golden cells, honey dripping from one side, a bee on the other
    dot(ctx, 0, 0, 29, '#a75a08');
    let n = 0;
    for (let row = -2; row <= 2; row++) for (let col = -3; col <= 3; col++) {
      polygon(ctx, hexagon(col * 14.4 + (row & 1 ? 7.2 : 0), row * 12.6, 7.3, Math.PI / 6), ['#ffc42e', '#ffad12', '#ffd968'][(n++ * 7) % 3]);
    }
    path(ctx, 'M-28-12Q-14-6-10-14T6-13V-30H-28Z', '#fff0a8'); path(ctx, 'M-15-10V-3M-1-12V-6', null, '#fff0a8', 4);
    at(ctx, 7.2, 12.6, 0.5, 1, () => {
      for (const side of [-1, 1]) oval(ctx, side * 3, -5.6, 3.2, 4.6, side * 0.5, '#e9fbff', INK, 1);
      oval(ctx, 0, 0, 7.4, 5, 0, '#ffe14a', INK, 1.4); path(ctx, 'M-2-4.6V4.6M2-4.6V4.6', null, INK, 2); dot(ctx, 5.4, -1, 0.9, INK);
    });
  }) },
  'ball:dragonegg': { draw: ball(ctx => {                    // Dragon Egg: teal scales, lighter towards the top, with a glowing crack
    dot(ctx, 0, 0, 29, '#0d5c58');
    for (let row = 0; row < 7; row++) for (let col = -3; col <= 3; col++) {
      const x = col * 11 + (row % 2 ? 5.5 : 0), y = 27 - row * 8.4;
      if (Math.hypot(x, y) < 36) at(ctx, x, y, 0, 1, () => path(ctx, 'M-6-7Q-6 3 0 6Q6 3 6-7Z', ['#1fb5a0', '#35d6b2', '#7af0c4'][Math.min(2, row >> 1)], '#0a4a4a', 1.3));
    }
    path(ctx, 'M-6-30L-1-19L-7-12L2-6L-2 2', null, '#ffe45c', 3); path(ctx, 'M-1-19L7-15M2-6L9-4', null, '#ffe45c', 2.2);
  }) },
  'ball:tyre': { draw: ball(ctx => {                         // Racing Tyre: grey tread, two yellow marks, red spokes; no maker and no text
    dot(ctx, 0, 0, 29, '#8f98bb'); spin(ctx, 16, () => polygon(ctx, [-3.4, -29, -1.6, -23, 1.6, -23, 3.4, -29], '#3a4066'));
    dot(ctx, 0, 0, 23.8, '#3a4066');
    path(ctx, 'M-19.4-8A21 21 0 0 1-8-19.4M19.4 8A21 21 0 0 1 8 19.4', null, '#ffd23f', 3.6);
    dot(ctx, 0, 0, 15.6, '#eef2ff', INK, 1.4);
    spin(ctx, 5, () => polygon(ctx, [-2.6, -4, -4.4, -14.4, 4.4, -14.4, 2.6, -4], '#ff4d4d', INK, 1.1)); dot(ctx, 0, 0, 4.4, '#ffd23f', INK, 1.3);
  }) },
  'ball:haybale': { draw: ball(ctx => {                      // Hay Bale: rolled straw from the side; brown edge and red strings against sand and sunset
    dot(ctx, 0, 0, 29, '#7d4a10'); dot(ctx, 0, 0, 25, '#ffd45e');
    path(ctx, HAY_SPIRAL, null, '#a9660f', 2.5);
    spin(ctx, 11, i => line(ctx, 7 + i % 4 * 3, 2, 12 + i % 4 * 3, i % 2 ? 4 : 0, '#fff3b0', 1.5));
    path(ctx, 'M8-28L14-15M-28-12L-15-11M-12 27L-8 15', null, '#d92f2a', 4.2);
  }) },
  'ball:fossil': { draw: ball(ctx => {                       // Fossil: a cream spiral shell in brown stone
    dot(ctx, 0, 0, 29, '#8a6a52');
    for (let i = 0; i < 46; i++) {
      const a = i * 0.3, r = 2 * Math.exp(0.182 * a);
      oval(ctx, Math.cos(a) * r, Math.sin(a) * r, r * 0.42, Math.max(1.2, r * 0.2), a, i % 2 ? '#ffe3b5' : '#e9b77b', '#6b4a33', 0.9);
    }
    dot(ctx, 0, 0, 2.6, '#ffe3b5', '#6b4a33', 1); ring(ctx, 27.4, '#4d3424', 1.6);
  }) },
  'ball:frogking': { draw: ball(ctx => {                     // Frog King's Ball: the golden ball of the tale, a green crown inside a ring of pearls
    const gold = ctx.createRadialGradient(-9, -11, 2, 0, 0, 30);
    gold.addColorStop(0, '#fff6b8'); gold.addColorStop(0.4, '#ffd034'); gold.addColorStop(1, '#d98a00');
    dot(ctx, 0, 0, 29, '#6e4300');
    ctx.beginPath(); ctx.arc(0, 0, 27, 0, TAU); ctx.fillStyle = gold; ctx.fill();
    spin(ctx, 9, () => dot(ctx, 21.5, 0, 2.6, '#38a852', '#1c5a2c', 1));
    path(ctx, 'M-13 9L-14.5-8L-7-1L0-13L7-1L14.5-8L13 9Z', '#38a852', '#1c5a2c', 2);
    for (const x of [-7.5, 0, 7.5]) dot(ctx, x, 4.4, 1.9, '#fff3a8');
  }) },
  'ball:blossom': { draw: ball(ctx => {                      // Cherry Blossom: one pink blossom with five notched petals on fresh green; the pale rim shows at night
    dot(ctx, 0, 0, 29, '#e4ffc4'); dot(ctx, 0, 0, 25.8, '#3f9f3d', '#1f6a2c', 1.4);
    spin(ctx, 5, () => path(ctx, 'M0-3C-7-7-12.4-16-6.8-23.6L0-19.6L6.8-23.6C12.4-16 7-7 0-3Z', '#ffb8da', '#a3215f', 1.7));
    spin(ctx, 5, () => line(ctx, 0, -4, 0, -13, '#e2559a', 2));
    dot(ctx, 0, 0, 5.4, '#ffd23f', '#a05a00', 1.3);
  }) },
  'ball:palm': { draw: ball(ctx => {                         // Palm Island: one large palm, a stripe of sea and a stripe of sand in flat colours, so it reads when small; no sun, that is Midsummer's ball
    dot(ctx, 0, 0, 29, '#fff6d8'); dot(ctx, 0, 0, 25.6, '#ffd447');
    path(ctx, 'M-25 5.5H25A25.6 25.6 0 0 1-25 5.5Z', '#1596d6'); path(ctx, 'M-22 13C-12 7.5 12 7.5 22 13A25.6 25.6 0 0 1-22 13Z', '#fff0b8');
    path(ctx, 'M-3 17C-5 8-4 0-1-6L4-6C1 1 2 9 5 17Z', '#8a4a1f', '#43230d');
    path(ctx, 'M1-6C-7-12-19-10-22.5 5C-14-2-7-1 1-6ZM1-6C9-12 19-10 23.5 4C15-2 9-1 1-6ZM1-6C-3-17-12-22-21-15C-13-15-6-11 1-6ZM1-6C4-17 13-22 21.5-15C14-15 7-11 1-6ZM1-6C-5-13-4-21 1-25C6-21 7-13 1-6Z', '#1f9d45', '#0b4a22', 1.8);
  }) },
  'ball:leaf': { draw: ball(ctx => {                         // Maple Leaf: a tilted leaf, one half yellow and one half orange, on dark red; two colours, so it is no flag
    dot(ctx, 0, 0, 29, '#ffe9c2'); dot(ctx, 0, 0, 25.8, '#8b2436', '#4d0f1b', 1.4);
    ctx.rotate(Math.PI / 10); ctx.scale(0.96, 0.96);
    path(ctx, 'M0-24L4.4-15.6L9.6-18.4L7.4-7.6L14.4-14.4L16.4-9.8L24-11L20.8-4L24.4-.6L12.4 9.4L13.8 14L1.7 12.2L2.2 23H-2.2L-1.7 12.2L-13.8 14L-12.4 9.4L-24.4-.6L-20.8-4L-24-11L-16.4-9.8L-14.4-14.4L-7.4-7.6L-9.6-18.4L-4.4-15.6Z', '#ffb21f', '#5e1410', 1.7);
    at(ctx, 0, 0, 0, 0.94, () => path(ctx, 'M0 22V-24L4.4-15.6L9.6-18.4L7.4-7.6L14.4-14.4L16.4-9.8L24-11L20.8-4L24.4-.6L12.4 9.4L13.8 14L1.7 12.2L2.2 22Z', '#f0701c'));
    path(ctx, 'M0 22V-17M0 6L-15-3.4M0 6L15-3.4M0-3L-7-11M0-3L7-11', null, '#5e1410', 1.6);
  }) },
  'ball:comet': { draw: ball(ctx => {                        // Comet: a gold head with a blue tail around the ball; the light rim shows at night
    dot(ctx, 0, 0, 29, '#d6f9ff'); dot(ctx, 0, 0, 24.6, '#1c2c80');
    path(ctx, 'M17 14C4 27-19 20-22-1C-23-10-19-17-13-21C-15-8-7 2 7 1Z', '#2f7be8');
    path(ctx, 'M15 14C4 22-13 16-17 0C-18-6-17-11-14-16C-13-4-5 5 8 4Z', '#7fe0ff');
    path(ctx, 'M13 13C4 17-7 12-11 1C-6 7 1 8 9 6Z', '#ffffff');
    dot(ctx, 11.5, 8.5, 8.6, '#ffc62e', '#7a4300', 1.8); dot(ctx, 10, 7, 4.6, '#fff6c8');
    for (const [x, y, r] of [[4, -15, 2.6], [17, -9, 1.9], [-3, -7, 1.5]]) at(ctx, x, y, 0, r, () => polygon(ctx, [0, -2, 0.6, -0.6, 2, 0, 0.6, 0.6, 0, 2, -0.6, 0.6, -2, 0, -0.6, -0.6], '#ffffff'));
  }) },
  'ball:icecomet': { draw: ball(ctx => {                     // Ice Comet: a cracked ice core on one side, its blue flames stream to the other, so it reads as a comet when small
    dot(ctx, 0, 0, 29, '#e2fbff'); dot(ctx, 0, 0, 25.4, '#123a8c');
    path(ctx, 'M20-3C16-13 6-15 2-24C-3-19-4-15-5-10.5C-9-15-13-17-19-16C-16-12-14-8-12-4C-17-4-20-2-24 3C-15 4-11 9-6 19C3 27 21 21 21 8Z', '#2f9df2');
    path(ctx, 'M17-3C12-10 5-11 2-18C0-13-1-10-2-6C-6-10-9-11.5-14-12C-12-8-10-5-8-1C-12-1-15 0-18 2C-10 4-6 8-3 15C5 23 19 18 19 7Z', '#8fe6ff');
    path(ctx, 'M13-2C8-6 5-7 3-11C2-7 1-5 0-3C-4-5-6-6-10-8C-8-4-6-2-5 1C-7 1-9 1-11 2C-6 4-3 7-1 11C6 18 16 14 16 6Z', '#f2fdff');
    const ice = ctx.createRadialGradient(6, 6, 0, 6, 6, 14);
    ice.addColorStop(0, '#ffffff'); ice.addColorStop(0.6, '#d3f5ff'); ice.addColorStop(1, '#8bd8f7');
    ctx.beginPath(); ctx.arc(8, 8, 10.5, 0, TAU); paint(ctx, '#d3f5ff', '#0f2f74', 2); ctx.beginPath(); ctx.arc(8, 8, 9.5, 0, TAU); ctx.fillStyle = ice; ctx.fill();
    path(ctx, 'M2 3L6 5L5 9L9 11L8 15M9 11L14 8', null, '#4aa6d8', 1.6);
  }) },
  'ball:porthole': { draw: ball(ctx => {                    // Porthole: a brass ring with bolts, a yellow fish looks in from blue water
    dot(ctx, 0, 0, 29, '#6b3d06'); dot(ctx, 0, 0, 26.8, '#ffc63d'); ring(ctx, 25.6, '#fff0a8', 1.4);
    spin(ctx, 8, () => dot(ctx, 23.4, 0, 1.9, '#fff3b8', '#8a5208', 1.2));
    dot(ctx, 0, 0, 20.4, '#0f5fae', '#6b3d06', 2.4);
    ctx.save(); ctx.beginPath(); ctx.arc(0, 0, 19.2, 0, TAU); ctx.clip();
    path(ctx, 'M-21-21H21V-9Q10-12 0-9T-21-9Z', '#7fe3f7'); path(ctx, 'M-21-9Q-10-6 0-9T21-9V5Q10 2 0 5T-21 5Z', '#249fdb');
    path(ctx, 'M-13 20Q-16 14-12 10M-7 20Q-5 15-8 12', null, '#35d39a', 2.8);
    ctx.restore();
    path(ctx, 'M-5 1L-15-7.4Q-12.4 1-15 9.4Z', '#ffb300', INK, 1.7);
    path(ctx, 'M1-7Q4-14 10-7M2 9Q4 14 8 9.6', '#ffb300', INK, 1.7);
    path(ctx, 'M-8.6 1Q-3-10 6-9Q14.6-7 15.4 1Q14.6 9 6 11Q-3 12-8.6 1Z', '#ffe03d', INK, 1.9);
    dot(ctx, 9, -1.6, 3.5, '#ffffff', INK, 1.2); dot(ctx, 9.9, -1.5, 1.7, INK); path(ctx, 'M9 6Q11.4 6.6 13 4.8', null, INK, 1.5);
    dot(ctx, 13, -13, 1.6, '#ffffff');
  }) },
  'ball:pearl': { draw: ball(ctx => {                       // Pearl: an open pink shell with a large white pearl
    dot(ctx, 0, 0, 29, '#d4f7ff'); dot(ctx, 0, 0, 25.8, '#1577b8');
    path(ctx, 'M-20 4Q-24-12-13-19Q-7-24 0-22Q7-24 13-19Q24-12 20 4Q10 9 0 9T-20 4Z', '#ff9fb8', INK, 2);
    path(ctx, 'M-14 4L-16-11M-7 5L-8-18M0 5V-20M7 5L8-18M14 4L16-11', null, '#e0587f', 1.8);
    path(ctx, 'M-21 5Q-10 11 0 11T21 5Q20 18 9 22H-9Q-20 18-21 5Z', '#ff7f9f', INK, 2);
    path(ctx, 'M-13 10L-7 21M-4.5 12L-2.5 22M4.5 12L2.5 22M13 10L7 21', null, '#c93f69', 1.6);
    dot(ctx, 0, 2, 9.4, '#fdf7ee', INK, 1.8); path(ctx, 'M-6 5Q-1 10 6 6Q3 12-2 10Q-5 9-6 5Z', '#d9cbe6'); oval(ctx, -3, -2, 2.8, 1.9, -0.6, '#ffffff');
  }) },
  'ball:rosette': { draw: ball(ctx => {                     // Rosette: a red pleated prize ribbon with a gold star and two tails
    dot(ctx, 0, 0, 29, '#ffffff'); dot(ctx, 0, 0, 26.2, '#2466dd');
    path(ctx, 'M-9 6L-17 24L-9.6 21.6L-4.4 28L1 8Z', '#ff4153', INK, 1.8); path(ctx, 'M9 6L17 24L9.6 21.6L4.4 28L-1 8Z', '#ff4153', INK, 1.8);
    at(ctx, 0, -3.8, 0, 1.2, () => {
      dot(ctx, 0, 0, 17.4, INK);
      spin(ctx, 12, i => path(ctx, 'M0 0L-4.2-15.4Q0-18.6 4.2-15.4Z', i % 2 ? '#ff2f45' : '#ffffff'));
      dot(ctx, 0, 0, 11, '#ffcf33', INK, 1.7);
      polygon(ctx, Array.from({ length: 10 }, (_, i) => [Math.sin(i * TAU / 10) * (i % 2 ? 3.7 : 8.4), 0.6 - Math.cos(i * TAU / 10) * (i % 2 ? 3.7 : 8.4)]).flat(), '#ffffff', '#9a5a00', 1.2);
    });
  }) },
  'ball:maskedball': { draw: ball(ctx => {                  // Masked Ball: a hero mask with a knot on a comic burst
    dot(ctx, 0, 0, 29, '#ff7a1c'); dot(ctx, 0, 0, 26.4, '#ffe14a');
    spin(ctx, 9, () => path(ctx, 'M0 0L-4.6-27L4.6-27Z', '#ffb52b'));
    path(ctx, 'M16-4L28-15L26-4L29 5L17 4Z', '#4a2bd0', INK, 1.8);
    path(ctx, 'M0-5.4Q8-14 19-10.4Q24.6-7 22.4 2Q19 12.4 10 12.4Q3 12 0 5Q-3 12-10 12.4Q-19 12.4-22.4 2Q-24.6-7-19-10.4Q-8-14 0-5.4Z', '#4a2bd0', INK, 2.2);
    path(ctx, 'M3.6 2.4Q8-7 18-5.4Q19 5.4 10 7.4Q4.6 7.2 3.6 2.4Z', '#ffffff', INK, 1.4); path(ctx, 'M-3.6 2.4Q-8-7-18-5.4Q-19 5.4-10 7.4Q-4.6 7.2-3.6 2.4Z', '#ffffff', INK, 1.4);
    dot(ctx, 10.4, 1.4, 2.9, INK); dot(ctx, -10.4, 1.4, 2.9, INK);
    path(ctx, 'M-8 17.4Q0 22.6 8 17.4', null, INK, 2.6);
  }) },
  'ball:pocketwatch': { draw: ball(ctx => {                 // Pocket Watch: a gold case with a crown, a cream face, blue hands
    dot(ctx, 0, 0, 29, '#d9c6ff'); dot(ctx, 0, 0, 26.6, '#5a35c9');
    ctx.beginPath(); ctx.arc(0, -21.6, 4.4, 0, TAU); ctx.strokeStyle = INK; ctx.lineWidth = 5.4; ctx.stroke(); ctx.strokeStyle = '#ffc93c'; ctx.lineWidth = 2.6; ctx.stroke();
    path(ctx, 'M-4.6-20H4.6V-14H-4.6Z', '#ffc93c', INK, 1.6);
    dot(ctx, 0, 4.4, 22, '#ffc93c', INK, 2); dot(ctx, 0, 4.4, 17.8, '#fffaf0', '#a86a00', 1.8);
    at(ctx, 0, 4.4, 0, 1, () => {
      spin(ctx, 12, i => i % 3 ? line(ctx, 0, -15.4, 0, -13.8, INK, 1.2) : line(ctx, 0, -14.6, 0, -11.6, INK, 2.8));
      line(ctx, 0, 0, -6.4, -5.4, '#1f4fd8', 4); line(ctx, 0, 0, 7.6, -8.2, '#1f4fd8', 3); dot(ctx, 0, 0, 2.6, '#f0394a');
    });
    path(ctx, 'M-19.6 0Q-17.6-9-10-14', null, '#fff3c0', 2);
  }) },
} satisfies Partial<Record<BallId, BallStyle>>;
