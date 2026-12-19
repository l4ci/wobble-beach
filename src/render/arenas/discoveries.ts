import type { Arena } from '../../config/arenas';
import type { ArenaActorId } from '../../config/arena-actors';
import { brushes } from './brushes';

type Cast = (x: number, y: number, width: number, height: number, air?: number) => void;
interface Effect {
  x: number;
  y: number;
  start: number;
  duration: number;
}

/** The message bottle shows once per match: opening it spends it for the rest of the match. */
export interface Bottle { spent(): boolean; spend(): void }

/** Local, cosmetic-only encounters. One animation per kind keeps repeated taps bounded. */
export function discoveries(ctx: CanvasRenderingContext2D, arena: Arena, night: boolean, cast: Cast, bottle: Bottle) {
  const { local, alpha, oval, dot, path, poly, line, star, glow, rect } = brushes(ctx);
  const { sin, cos, abs, PI } = Math;
  const ink = '#242041',
    gold = '#ffbd30',
    white = '#fffdeb',
    mint = '#58fff3';
  const effects = new Map<string, Effect>();
  let t = 0,
    trainX = 0,
    trainSeen = -10,
    lastChalet = '',
    lastTap = -10;
  const play = (name: string, x: number, y: number, duration: number, delay = 0) => effects.set(name, { x, y, start: t + delay, duration });
  function animate(name: string, paint: (x: number, y: number, u: number) => void) {
    const e = effects.get(name);
    if (!e) return;
    const u = (t - e.start) / e.duration;
    if (u >= 1) {
      effects.delete(name);
      return;
    }
    if (u >= 0) alpha(Math.min(1, 12 * u, 7 * (1 - u)), () => paint(e.x, e.y, u));
  }
  function wave(x: number, y: number, color: string, u: number, bear = false) {
    local(x, y, 1, () => {
      const fur = bear ? '#e59155' : '#f6b27f';
      if (bear) for (const d of [-1, 1]) dot(d * 9, -19, 5, fur);
      line(ink, 5, 6, -3, 14, -7, 14 + sin(25 * u) * 5, -15);
      dot(14 + sin(25 * u) * 5, -16, 3, fur);
      rect(-9, -7, 18, 12, color, 5, ink, 1.4);
      oval(0, -13, 10, 9, fur, 0, ink, 1.2);
      for (const d of [-1, 1]) dot(d * 4, -14, 1.45, ink);
      path('M-3 -10q3 4 6 0', null, ink, 1.3);
      if (!bear) {
        rect(-10, -23, 18, 6, color, 3);
        rect(-10, -19, 24, 3, ink, 1);
      }
    });
  }
  function koi(x: number, y: number, scale: number, angle: number) {
    local(
      x,
      y,
      scale,
      () => {
        poly('#ff9444', -6, 0, -13, -5, -12, 5);
        oval(0, 0, 9, 4, white);
        oval(-2, 0, 3, 4, '#ff682b');
        dot(5, 0, 3, '#ff903b');
        dot(6, -1, 1, ink);
      },
      angle
    );
  }
  function bottleX() {
    return 287 + 24 * sin(t * 0.71);
  }
  function bottleY() {
    return 462 + 2.7 * sin(t * 3);
  }
  return {
    interact(x: number, y: number, kind: string, sea: boolean) {
      if (arena === 'city' && night && t - trainSeen < 0.2 && abs(x - trainX) < 130 && abs(y - 375) < 19) play('passenger', x, y, 1.6);
      if (arena === 'stadium' && kind === 'cheer') {
        if (abs(y - (356 - (x - 500) ** 2 * 0.000216)) < 25) play('mascot', x, y, 2.4);
        if (y > 385) play('flash', x, y, 1.2);
      }
      if (arena === 'jungle' && (x < 180 || x > 820) && y > 335 && y < 490) play('frog', x, y, 1.4);
      if (arena === 'snow' && kind === 'window') {
        if ((x > 500 ? 'east' : 'west') === lastChalet && t - lastTap < 1.6) play('cocoa', x > 500 ? 852 : 155, 352, 2.5);
        lastChalet = x > 500 ? 'east' : 'west';
        lastTap = t;
      }
      if (arena === 'lake' && kind === 'water' && sea) play('scatter', x, y, 1.6);
      if (arena === 'lake' && kind === 'lantern' && sea) play('boat', x, 431, 6);
      if (arena === 'moon') {
        if (kind === 'radio') play('reply', 737, 151, 1.55, 1.05);
        if (y > 468 && y < 600) play('boots', x, y, 4.2);
      }
      if (arena === 'cove') {
        if (kind === 'beacon') play('keeper', 818, 233, 2.5, 2.25);
        if (kind === 'water' && night && sea) play('plankton', x, y, 1.65);
      }
      if (arena === 'beach' && sea && !bottle.spent() && Math.hypot(x - bottleX(), y - bottleY()) < 22) {
        bottle.spend();
        play('message', x, y, 3);
        return true;
      }
      return false;
    },
    smile(x: number, y: number) {
      play('smile', x, y, 2.2);
    },
    duet(x: number, y: number) {
      play('bird', x, y, 2.5);
    },
    /** One step of an actor's turn, `p` seconds after it entered. Only the actors with a part here paint something. */
    actor(id: ArenaActorId, p: number) {
      switch (id) {
        case 'train':
          trainX = p * 126 - 134;
          trainSeen = t;
          animate('passenger', (_x, _y, u) => wave(trainX - 86, 373, '#58d4e4', u));
          break;
        case 'monkey': {
          const u = p / 4.3;
          if (u <= 1)
            alpha(Math.min(1, 7 * u, 7 * (1 - u)), () => {
              const x = 94 + 204 * u,
                y = 109 + 120 * sin(u * PI);
              line('#285333', 3, 193, 10, x, y);
              local(
                x,
                y,
                1,
                () => {
                  path('M8 13 Q31 4 24 22 Q19 31 16 22', null, '#733733', 4);
                  for (const s of [-1, 1]) dot(10 * s, 0, 5, '#8e4934');
                  oval(0, 11, 8, 11, '#974d31');
                  dot(0, 0, 11, '#703835');
                  oval(0, 2, 8, 7, '#ffc177');
                  for (const s of [-1, 1]) dot(s * 3, 0, 1.35, ink);
                  line('#733733', 4, -4, 11, -7, -13, 0, -19);
                },
                cos(PI * u) * 0.46
              );
              const drop = Math.max(0, u - 0.37);
              if (y + 10 + drop * drop * 840 < 437)
                local(x + 6, y + 10 + drop * drop * 840, 1, () => path('M-7 5Q-4 -5 1 -3L8 4 2 2 0 7 -3 1Z', gold), drop * 11);
            });
          break;
        }
        case 'skier': {
          const u = p / 5.5;
          if (u <= 1.24)
            alpha(Math.min(1, 5 * (1.24 - u)), () => {
              const end = Math.min(u, 1);
              for (const d of [-2, 2]) {
                ctx.beginPath();
                for (let j = 0; j < end * 70; j++) ctx.lineTo(303 + j * 2 + sin(j * 0.21) * 21 + d, 310 + j * 1.63);
                ctx.strokeStyle = '#e6fbff';
                ctx.lineWidth = 1.6;
                ctx.stroke();
              }
              if (u < 1)
                local(
                  303 + 140 * u + sin(u * 14.7) * 21,
                  310 + 114 * u,
                  1,
                  () => {
                    line(ink, 2, -7, 1, 8, 0);
                    line('#eb3a4d', 4, 0, 0, 1, -7);
                    dot(1, -10, 3.8, ink);
                  },
                  cos(u * 14.7) * 0.4
                );
            });
          break;
        }
        case 'hayBale': {
          // The bird that runs after the hay bale.
          const x = p * 155 - 165,
            y = 557;
          if (x > -30 && x < 1040) {
            cast(x, y + 6, 10, 21);
            local(x, y, 1, () => {
              for (const d of [-1, 1]) line('#97402f', 2, 0, -3, sin(p * 28) * d * 9, 6);
              poly(ink, -2, -6, -26, -17, -17, -8);
              oval(0, -6, 12, 6, '#3b5f86', -0.2);
              line('#32405b', 5, 5, -8, 8, -17);
              dot(9, -17, 6, '#32547b');
              dot(10, -19, 2, white);
              poly(gold, 13, -16, 22, -14, 14, -13);
              for (let j = 0; j < 5; j++) oval(-10 - 9 * j, 4 + 3 * sin(j + p * 8), 6, 1.6, '#ffe8ab99');
            });
          }
          break;
        }
      }
    },
    /** The painting that always runs: reactions to taps, water life and the bottle. The turns of the actors come through `actor`. */
    draw(seconds: number, sea: boolean) {
      t = seconds;
      switch (arena) {
        case 'city':
          if (t - trainSeen > 0.2) effects.delete('passenger');   // the train left: a wave that is still running ends with it
          animate('smile', (x, y) =>
            local(x, y - 15, 1, () => {
              glow(0, 0, 32, '#ffd40061');
              dot(-6, -4, 2, gold);
              dot(6, -4, 2, gold);
              path('M-11 0 Q0 16 11 0', null, gold, 2.4);
            })
          );
          break;
        case 'stadium':
          animate('mascot', (x, y, u) => wave(x, y + 5 - 20 * Math.min(1, 6 * u, 6 * (1 - u)), x < 500 ? '#ff8b45' : '#45dfff', u, true));
          animate('flash', (x, y, u) => {
            for (let i = 0; i < 5; i++) {
              const a = Math.max(0, 1 - abs(u - 0.1 - 0.19 * i) * 8);
              if (a) {
                const px = x + (i - 2) * 24;
                glow(px, y, 16 * a, '#fffebe99');
                star(px, y, 9 * a, white);
              }
            }
          });
          break;
        case 'jungle':
          animate('frog', (x, y, u) => {
            const dx = x < 500 ? 61 : -61,
              v = Math.min(1, 1.6 * u);
            local(x + dx * v, y - 52 * sin(v * PI) + 8 * sin((PI * Math.max(0, u - 0.625)) / 0.375), 1, () => {
              if (v === 1) oval(0, 7, 23, 4, '#27aa6d', -0.1);
              oval(0, 0, 11, 6, '#72d95a', 0, ink, 1);
              for (const s of [-1, 1]) {
                dot(s * 5, -5, 4, '#9dea59');
                dot(s * 5, -6, 2, ink);
              }
            });
          });
          break;
        case 'snow':
          animate('cocoa', (x, y, u) => {
            for (let j = 0; j < 8; j++) {
              const v = Math.max(0, u - j * 0.037);
              oval(x + sin(v * 9) * 5, y - 53 * v, 4 + 4 * v, 4 + 3 * v, '#ffffff5a');
            }
            local(x + sin(u * 9) * 5, y - 53 * u, Math.min(1, u * 2), () => path('M0 5C-21 -6 -5 -18 0 -9C6 -19 20 -6 0 5', '#fff7f9'));
          });
          break;
        case 'canyon':
          animate('bird', (x, y, u) => {
            const dx = x < 500 ? 83 : -83;
            local(x + dx * u, y - 18 - 36 * sin(PI * u), 1, () => {
              line('#481935', 1.5, 0, 0, 12, 5);
              oval(-3, 0, 8, 4, '#008779', 0.35);
              dot(2, -2, 3.6, '#35dbc4');
              dot(3, -3, 1, ink);
              oval(-9, -4, 10, 3, '#a6fff1', 0.8 * sin(u * 120));
            });
          });
          break;
        case 'lake':
          if (!sea) break;
          {
            const scattered = effects.get('scatter');
            for (let i = 0; i < 4; i++) {
              const x = 163 + i * 220 + 67 * sin(0.54 * t + i),
                y = 416 + 13 * sin(i + t * 0.83);
              const surge = scattered ? sin((PI * (t - scattered.start)) / scattered.duration) : 0;
              alpha(0.82, () => koi(x + surge * (i % 2 ? 54 : -54), y + 9 * surge, 1, cos(0.54 * t + i) > 0 ? 0 : PI));
            }
          }
          if ((effects.get('scatter')?.start ?? t) + 1.6 < t) effects.delete('scatter');
          animate('boat', (x, y, u) =>
            local(
              x + (500 - x) * u + 22 * u,
              y + 2 * sin(20 * u),
              1,
              () => {
                poly(white, -19, -6, 0, -2, 17, -7, 9, 4, -10, 4);
                poly('#ff96ae', -8, -4, 0, -14, 8, -4);
                line('#ffe8b7', 1.5, -18, 6, 16, 6);
              },
              sin(u * 16) * 0.12
            )
          );
          break;
        case 'moon':
          animate('reply', (x, y, u) => {
            for (let j = 0; j < 3; j++) {
              const v = Math.max(0, 1 - abs(u - 0.24 * j - 0.2) * 7);
              if (v) {
                glow(x + j * 12, y + 4 * j, 24 * v, '#a0fffeaa');
                star(x + j * 12, y + 4 * j, 8 * v, mint);
              }
            }
          });
          animate('boots', (x, y, u) => {
            for (let j = 0; j < 2; j++)
              if (u > j * 0.09)
                local(
                  x + 15 * j - 9,
                  y - j * 13,
                  1,
                  () => {
                    oval(0, 0, 5, 9, '#56528188');
                    for (let i = -2; i <= 2; i++) line('#b9bae6', 1, -4, i * 3, 4, i * 3);
                  },
                  j ? 0.44 : 0.18
                );
          });
          break;
        case 'cove':
          animate('keeper', (x, y, u) => wave(x, y, '#2d6ccb', u));
          animate('plankton', (x, y, u) => {
            for (let j = 0; j < 18; j++) {
              const a = x + (j - 9) * 11 * u,
                b = y + sin(j + u * 5) * 5;
              glow(a, b, 8, '#39fffda6');
              dot(a, b, 1.8, mint);
            }
          });
          break;
        case 'beach':
          if (!sea) break;
          if (!effects.has('message') && !bottle.spent())
            local(
              bottleX(),
              bottleY(),
              1,
              () => {
                rect(-14, -6, 22, 12, '#27c4b8', 5, ink, 1.4);
                rect(6, -3, 8, 6, '#64edde', 1, ink, 1);
                rect(13, -3, 4, 6, '#e4973f');
                rect(-10, -4, 12, 8, '#fff0c8', 2);
                line(white, 1, -10, -4, 1, -4);
              },
              -0.33 + 0.08 * sin(t * 3)
            );
          animate('message', (x, y, u) =>
            local(
              x,
              y - 58,
              Math.min(1, u * 8),
              () => {
                rect(-34, -23, 68, 46, '#ffedae', 5, ink, 2);
                poly('#4b9a91', -29, 16, -11, -13, 14, 16);
                poly('#45848d', -5, 16, 13, -18, 28, 16);
                poly(white, 6, -5, 13, -18, 19, -4, 11, -8);
                dot(-23, -12, 5, '#f77a4b');
              },
              -0.1
            )
          );
          break;
      }
    },
  };
}
