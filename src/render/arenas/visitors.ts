import type { Gimmick, GimmickOf, GimmickType, CrabVariant } from '../../config/gimmick-state';
import { kiteGeometry, octopusGeometry, quadraticPoint } from '../../fx/gimmick-geometry';
import { drawKite } from '../gimmicks/kite';
import type { Rng } from '../../sim/rng';
import { brushes } from './brushes';

const { sin, cos, abs, PI } = Math,
  TAU = 2 * PI;
export function visitorPainter(ctx: CanvasRenderingContext2D) {
  const { local, alpha, paint, rect, oval, dot, path, poly, line, grad, glow, star } = brushes(ctx);
  // World coordinates stay aligned with the hit geometry in fx/gimmicks.
  const navy = '#243156',
    white = '#fffdf2',
    coral = '#ff5146',
    amber = '#ffc436';
  function eye(x: number, y: number, r = 1.6) {
    dot(x, y, r, '#172443');
    dot(x - r * 0.32, y - r * 0.38, r * 0.33, '#fff');
  }
  function glint(x: number, y: number, r: number, t: number) {
    alpha(0.77 + 0.21 * cos(t * 0.07), () => star(x, y, r * (0.77 + 0.22 * sin(t * 0.065)), white));
  }
  function contact(rx: number, dy = 6) {
    oval(0, dy, rx, rx * 0.19, '#53274430');
    oval(0, dy, rx * 0.7, rx * 0.1, '#53274424');
  }
  function wake(x: number, y: number, w: number, t: number) {
    for (let i = 0; i < 5; i++) {
      const dx = sin(t * 0.044 + i * 1.7);
      oval(x + dx * w * 0.64, y + i * 0.92, w * (0.3 + 0.06 * i), 0.55, '#eefffcad');
    }
  }
  function wing(t: number, small = false) {
    const k = sin(t);
    for (const s of [-1, 1])
      local(
        0,
        0,
        s,
        () => {
          const tip = k * 6;
          path(`M0 0 Q7 -7 17 ${tip} L12 ${tip * 0.7 + 2} Q8 -1 1 3Z`, small ? '#fff5fe' : '#fffefa', small ? '#94527d' : '#3e5e88', 0.8);
          poly(small ? '#ff8aaa' : navy, 11, tip * 0.61 - 1, 17, tip, 13, tip * 0.78 + 2, 10, tip * 0.54 + 1);
        },
        0,
        1
      );
    oval(0, 1, 4, 3.8, white, 0, small ? '#ac5189' : '#526494', 0.8);
    poly('#fa911a', 2, 1, 7, 2, 2, 3);
    eye(0.7, 0.1, 0.97);
  }
  const revisions: { [K in GimmickType]: (g: GimmickOf<K>, sea?: boolean) => void } = {
    gulls({ t }) {
      for (let i = 0; i < 3; i++) local(-40 * i, (i % 2) * 18 + sin(t * 0.05 + i) * 4, 1, () => wing(t * 0.1 + i * 1.3));
    },
    swallows({ t }) {
      for (let i = 0; i < 3; i++)
        local(
          -18 * i + sin(t * 0.07 + i * 2) * 6,
          sin(t * 0.09 + i * 1.7) * 14 + i * 8,
          1,
          () => {
            const k = sin(t * 0.45 + i) * 4;
            path(
              `M0 1 Q-2 -3 -7 ${k - 2} Q-4 ${k + 1} -2 2 L-5 5 L0 3 L2 5 L2 2 Q5 ${k + 1} 7 ${k - 3} Q4 -3 0 1Z`,
              '#24365f',
              '#233052',
              0.65
            );
            oval(0, 0, 2.4, 1.9, '#274176');
            oval(1, 1, 1.6, 0.95, '#ff8150');
          },
          -0.29
        );
    },
    heron({ t }) {
      local(0, sin(t * 0.04) * 3, 1, () => {
        const f = sin(t * 0.07) * 14;
        for (let i = 0; i < 2; i++) line('#37466c', 1.8, -7, 3, -30 + i * 3, 6 + 4 * i, -35 + i * 3, 5 + 5 * i);
        path(`M7 1 Q5 -11 -10 ${-17 + f * 1.2} l-10 2 Q-13 ${-5 + f * 0.7} -7 2Z`, '#8097c4', '#344877', 1.1);
        path('M-21 2 Q-10 -9 12 -3 Q20 0 18 -8 C17 -17 34 -16 31 -10 L25 -7 Q24 9 10 4 Q-4 9 -21 2Z', white, '#364c74', 1.1);
        path('M15 -15 Q23 -16 30 -13 L23 -11 Q19 -14 12 -11Z', navy);
        path('M30 -12 L43 -9 L30 -8Z', '#ffb332', '#a04f30', 0.7);
        eye(26, -11, 1.5);
        const y = -13 + f * 1.1;
        path(`M7 1 Q-3 -9 -18 ${y} l-11 1 6 3 -5 1 8 3 Q-9 4 7 1Z`, grad(-13, 2, '#8293bc', '#d5ecff'), '#364a77', 1.1);
        path(`M-29 ${y + 1} l11 -1 8 8 -10 -3 -8 0 5 -1Z`, '#425783');
        path('M4 3 Q17 1 22 -2 Q19 7 4 3', '#afcff2');
      });
    },
    plane() {
      path('M-19 -3 L-29 -15 H-23 L-10 -4 M1 -4 L-12 -14 H-6 L10 -4', coral, '#344477', 1.2);
      path('M-25 -3 Q-6 -7 14 -6 Q22 -6 27 0 Q26 6 5 6 Q-21 7 -25 -3Z', grad(-6, 6, '#fff', '#fffde8', '#81bfff'), '#2f4273', 1.25);
      path('M-24 0Q-5 2 26 0Q23 3 6 3H-18Z', '#1674da');
      path('M15 -5H20L24 -2L16 -2Z', navy);
      for (let i = 0; i < 6; i++) rect(-13 + i * 4.6, -3.9, 2.7, 2.65, navy, 1.2);
      path('M5 1 H-7L-18 12H-11Z', '#e7f7ff', '#324671', 1);
      poly(coral, -16, 9, -7, 9, -11, 12, -18, 12);
      path('M-17 0H-26L-30 4H-23Z', '#ffbe29', navy, 0.9);
      star(-22, -11, 2.2, white);
    },
    kite(g, sea = true) {
      const {
        body,
        angle,
        string: { p0, p1, p2 },
      } = kiteGeometry(g, sea);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(p1.x, p1.y, p2.x, p2.y);
      paint(null, '#334a7096', 0.9);
      local(
        body.x,
        body.y,
        1,
        () => {
          let x = 0,
            y = 18;
          for (let j = 1; j <= 6; j++) {
            const a = sin(g.t * 0.2 + j) * 6,
              b = 18 + j * 9;
            line('#fff0ad', 1.4, x, y, a, b);
            if (j % 2)
              local(
                a,
                b,
                1,
                () => {
                  path('M-6 -4L6 3V-4L-6 3Z', j === 3 ? amber : coral, '#783652', 0.8);
                  dot(0, 0, 1.65, white);
                },
                0.17 * (x - a)
              );
            x = a;
            y = b;
          }
          path('M0 -21L15 0 0 20 -15 0Z', coral, navy, 1.6);
          poly(amber, 0, -20, 14, 0, 0, 0);
          poly('#00c5c6', 0, 0, -14, 0, 0, 19);
          path('M0 -20V19M-14 0L14 0', null, white, 1);
          star(0, 0, 7.6, white);
        },
        angle
      );
    },
    ufo({ t }) {
      local(0, sin(t * 0.08) * 6, 1, () => {
        glow(0, 3, 27, '#56f9db80');
        oval(0, 6, 14, 4, '#47e8db', 0, navy, 1);
        path('M-13 -2 C-13 -24 13 -24 13 -2Z', grad(-19, -3, '#c7ffff', '#41c0db', '#2772c8'), navy, 1.5);
        oval(0, -8, 7.1, 6.6, '#99ec60', 0, '#366580', 1);
        for (const s of [-1, 1]) eye(s * 3, -9, 1.55);
        path('M-1 -6Q0 -5 1 -6', null, navy, 0.85);
        path('M-10 -9Q-9 -13 -6 -14', null, '#ffffffc9', 2);
        oval(0, 0, 26, 7.4, grad(-6, 8, '#c4e3ff', '#7a7fcd', '#47438f'), 0, '#20264f', 1.6);
        path('M-25 -1Q0 -10 25 -1', null, '#defafa', 1.3);
        for (let i = -2; i <= 2; i++) {
          const x = i * 9.5,
            y = 2.7 - i * i * 0.6;
          const on = cos(t * 0.085 + i * 1.6) > 0.3;
          if (on) glow(x, y, 6, '#ffdc6ebb');
          dot(x, y, 2.35, on ? '#fff7a4' : '#ff7478');
        }
      });
    },
    rocket(g) {
      for (const q of g.trail) alpha(0.48 * (1 - q.t / 50), () => dot((q.x - g.x) * g.dir, q.y - g.y, 2 + q.t * 0.22, '#fff0d6'));
      local(
        0,
        0,
        1,
        () => {
          const k = cos(g.t * 0.34) * 2;
          glow(-20, 0, 15, '#ff842b9b');
          path(`M-12 -4Q-24 -6 ${-34 + k} 0Q-26 5 -12 4Z`, '#ff662c');
          poly('#ffed62', -14, -3, -28 + k, 0, -14, 3);
          poly(white, -14, -2, -23, 0, -14, 2);
          path('M-11 -1L-16 -12Q-8 -10 -4 -4V4Q-8 10 -16 12Z', coral, navy, 1.2);
          rect(-16, -4, 4, 8, navy, 1);
          path('M-13 -5 Q6 -9 17 0Q6 9 -13 5Z', grad(-6, 6, white, '#e1faff', '#98b9e8'), navy, 1.2);
          path('M6 -5 Q12 -4 17 0 Q13 4 6 5Z', coral, navy, 1);
          dot(-1, 0, 4, navy);
          dot(-1, 0, 2.95, '#259eea');
          dot(-2, -1, 1, white);
          path('M-14 0 L-6 -1 L-9 1Z', coral);
        },
        Math.atan2(g.vy, g.v)
      );
    },
    satellite({ t }) {
      local(
        0,
        0,
        1,
        () => {
          rect(-17, -2, 34, 4, '#e4faff', 1, navy, 1);
          for (const s of [-1, 1])
            local(
              0,
              0,
              s,
              () => {
                rect(12, -6, 23, 12, grad(-6, 6, '#468bea', '#223ea3'), 1.4, '#adceff', 1.15);
                for (let i = 1; i < 5; i++) line('#b9edff99', 0.73, 12 + i * 4.6, -6, 12 + i * 4.6, 6);
                line('#c6ffffbb', 0.7, 12, 0, 35, 0);
                alpha(0.18, () => poly(white, 15, -5, 21, -5, 30, 5, 24, 5));
              },
              0,
              1
            );
          rect(-1, -14, 2, 10, '#c5dcf5');
          path('M-8 -17Q-1 -4 7 -13Z', '#cbf5ff', navy, 1.3);
          line(white, 1.1, 0, -14, 3, -21);
          dot(3, -21, 1.9, '#ff9b37');
          rect(-9, -7, 18, 14, grad(-7, 7, '#fff3b7', '#ffc149', '#e47622'), 2.6, navy, 1.4);
          rect(-6, -4, 6, 8, navy, 1);
          dot(-3, 0, 1.95, '#52ddeb');
          dot(5, 2, 1.9, cos(t * 0.077) > 0 ? '#ff524d' : '#70344e');
          glint(30, -5, 4, t);
        },
        sin(t * 0.01) * 0.3
      );
    },
    meteor({ t, v, vy }) {
      local(
        0,
        0,
        1,
        () => {
          const tail = ctx.createLinearGradient(-90, 0, 0, 0);
          tail.addColorStop(0, '#ea386900');
          tail.addColorStop(0.8, '#ff6530');
          tail.addColorStop(1, '#ffcf3d');
          path('M-92 0L-3 -8Q11 -7 8 3Q7 9 -5 8Z', tail);
          poly('#ffbd29', -68, -1, 0, -5, 5, 5, -12, 6);
          poly(white, -44, 1, -1, -3, 1, 4);
          glow(0, 0, 16, '#ffdc5bce');
          dot(0, 0, 6.6, '#fff197');
          dot(0.5, 0, 5, '#9b4747');
          dot(1.7, -1, 3.6, '#5f3552');
          dot(2, -2, 1.6, '#c57452');
          for (let j = 0; j < 8; j++) {
            const k = (j * 0.61 + t * 0.013) % 1;
            alpha(1 - k, () => dot(-9 - k * 64, (j % 2 ? 1 : -1) * (6 + 4 * k), (j % 3) * 0.45 + 0.64, '#ffd77a'));
          }
        },
        Math.atan2(vy, v)
      );
    },
    row({ t, wave }) {
      const s = sin(t * 0.08);
      wake(-14, 9, 21, t);
      local(0, s * 1.5, 1, () => {
        local(2 - s * 3, -12, 1, () => {
          rect(-5, 2, 10, 11, '#1a78d6', 2, navy, 1);
          line(white, 1.4, -5, 6, 5, 6);
          dot(0, -1, 4.7, '#ffb577');
          eye(2, -1, 1);
          path('M-5 -3Q0 -13 5 -3H9V-2H-6Z', coral, navy, 0.9);
          if (wave) line('#ffb577', 2.8, 4, 5, 9 + sin(t * 0.24) * 3, -6);
        });
        path('M-23 -3 Q-3 0 23 -4 L16 7Q0 10 -16 7Z', grad(-4, 8, '#feb858', '#c55e2d', '#74303f'), navy, 1.1);
        path('M-22 -2 Q0 1 22 -3', null, white, 1.8);
        for (const x of [-2, 6]) {
          const a = x - 12 - s * 10;
          line('#6c3e32', 2, x, 0, a, 9);
          line('#d78335', 3, a + 2, 7, a - 2, 10);
        }
      });
    },
    sail({ t }) {
      const s = sin(t * 0.05);
      wake(-6, 10, 25, t);
      local(
        0,
        s * 2,
        1,
        () => {
          path('M-26 0 Q0 3 26 -1 L18 9Q-3 12 -20 9Z', '#154981', navy, 1.2);
          path('M-24 2 Q-6 5 24 1', null, white, 2.4);
          path('M-21 7 Q0 10 20 6', null, coral, 1.8);
          rect(-1, -36, 2, 37, navy);
          poly(coral, 0, -36, -13, -33, 0, -30);
          path('M2 -33 Q19 -20 22 -5L2 -4Z', '#ffb022', '#8e473a', 0.9);
          path('M2 -26Q13 -21 16 -17L2 -16Z M2 -12L19 -12L21 -8L2 -7Z', coral);
          path('M-2 -29Q-17 -17 -19 -5L-2 -5Z', grad(-27, -5, '#fff', '#defaff'), '#5477a3', 0.9);
          path('M-17 -9L-3 -10', null, '#32c2da', 2);
        },
        s * 0.05
      );
    },
    fish({ t }) {
      const p = t / 60;
      local(
        (p - 0.5) * 50,
        -55 * sin(p * PI),
        1,
        () => {
          path('M-11 0 Q-16 -7 -23 -8L-20 0L-23 8Q-15 7 -11 0 M-5 -5L-4 -11Q3 -9 5 -5Z', amber, navy, 1.2);
          oval(0, 0, 14, 7, grad(-7, 7, '#07c9e6', '#028ed7', '#bbfff1'), 0, navy, 1.2);
          path('M-12 2Q1 9 13 1Q5 11 -7 5Z', white);
          for (const x of [-6, -1]) path(`M${x} -6 q-2 2 0 6`, null, '#b3fff5', 2);
          eye(7, -1, 2.15);
          path('M10 2Q12 3 13 1', null, navy, 1);
          path('M2 1Q0 8 -6 5L-1 1Z', amber, navy, 0.8);
        },
        (p - 0.5) * 2.4
      );
    },
    cruise({ t }) {
      wake(-31, 11, 69, t);
      for (const x of [-23, 1]) {
        path(`M${x} -32l-3 -16h14l2 16Z`, coral, navy, 1.6);
        rect(x - 3, -48, 14, 4, navy);
        line(white, 1.7, x - 1, -40, x + 10, -40);
        for (let j = 0; j < 4; j++) {
          const k = (t * 0.007 + j * 0.25) % 1;
          alpha(0.54 * (1 - k), () => dot(x + 4 - k * 30, -51 - 21 * k, 3 + 6 * k, '#fbfff6'));
        }
      }
      line(navy, 1.5, 29, -32, 29, -53);
      poly('#fb4556', 29, -53, 13, -50, 29, -46);
      for (let i = 2; i >= 0; i--) {
        const w = [81, 67, 50][i],
          y = -12 - i * 11;
        rect(-w, y, 2 * w, 13, grad(y, y + 12, white, '#c6e7fb'), 3, navy, 1.4);
        rect(-w - 2, y, 2 * w + 4, 2, white, 1);
        for (let j = -w + 6; j < w - 5; j += 9) rect(j, y + 4, 5.6, 4, i === 2 ? '#218ab6' : '#375184', 1);
      }
      for (let i = -1; i <= 1; i++) rect(i * 22 - 8, -10, 16, 6, '#ff9441', 3, '#9b3b32', 0.9);
      path('M-91 -2 Q0 2 96 -3 L84 10 H-84Z', grad(-2, 10, '#20558e', '#172a4c'), navy, 1.6);
      path('M-90 -1Q0 2 95 -2', null, coral, 3.8);
      for (let i = -74; i <= 78; i += 11) dot(i, 5, 1.3, white);
      for (const x of [-55, 54]) {
        dot(x, -6, 5, coral);
        dot(x, -6, 3, white);
        dot(x, -6, 1.6, navy);
      }
    },
    dolphin({ t }) {
      const p = (t % 80) / 70;
      if (p >= 1) return;
      local(
        (p - 0.5) * 60,
        -48 * sin(p * PI),
        1,
        () => {
          path('M-19 0Q-25 -9 -32 -8 Q-31 -3 -26 0 Q-31 2 -31 8 Q-24 8 -19 0Z', '#3184ba', navy, 1.15);
          path(
            'M-22 0 Q-15 -6 -5 -8 Q-6 -12 -10 -15 Q-2 -16 4 -9 C17 -10 19 -5 22 -1 Q37 0 27 3 L18 4 Q10 12 -5 6 Q-14 3 -22 2Z',
            grad(-10, 6, '#48bce6', '#2786c2', '#265a9a'),
            navy,
            1.2
          );
          path('M-18 1Q0 2 9 -1Q15 -2 21 2L27 2L17 4Q10 10 -4 5Z', '#e7faff');
          path('M3 2Q2 8 -7 10L-2 2', '#2f76ad', navy, 1);
          eye(14, -2, 1.8);
          path('M17 1Q18 3 24 2', null, navy, 0.8);
          path('M-12 -4Q-7 -7 3 -7', null, '#9af6ff', 1.25);
        },
        (p - 0.5) * 2.2
      );
    },
    whale({ t }) {
      const up = Math.min(1, t / 60, (260 - t) / 60);
      wake(0, 2, 43, t);
      local(
        0,
        4 - 6 * up,
        1,
        () => {
          path('M-42 0 Q-33 -8 -9 -10 L-11 -15 Q-4 -14 -1 -11 Q35 -16 42 0Z', grad(-13, 0, '#4279a2', '#213c6c'), navy, 1.35);
          path('M-24 -6Q-13 -9 -7 -8 M1 -9 Q11 -11 18 -9', null, '#86cae4', 1.5);
          eye(28, -4, 1.8);
          if (t < 200) {
            const p = sin(Math.max(0, (t - 60) / 140) * PI);
            local(
              13,
              -11,
              1,
              () => {
                path('M0 0 Q-2 -29 -14 -16 Q-7 -32 0 -12 Q9 -33 15 -18 Q5 -26 0 0Z', '#b3f6ff', '#f4ffff', 1);
                for (let j = 0; j < 7; j++) dot(sin(4 * j) * (8 + j), -16 - j + 4 * sin(t * 0.06 + j), 1.2, '#eeffff');
              },
              0,
              p + 0.001
            );
          } else {
            const h = 14 * sin(((t - 200) / 60) * PI);
            path(
              `M-47 4Q-49 ${2 - h} -59 ${-h}Q-53 ${-h - 3} -48 ${3 - h} Q-44 ${-h - 3} -37 ${-h}Q-45 ${3 - h} -45 4`,
              '#285280',
              navy,
              1
            );
          }
        },
        0,
        Math.max(0.05, up)
      );
    },
    jellyfish({ t, night }) {
      const k = sin(t * 0.055);
      local(0, sin(t * 0.035) * 1.5, 1, () => {
        if (night) glow(0, 0, 18, '#79fdf99e');
        for (let i = -2; i <= 2; i++) {
          const a = sin(t * 0.045 + i * 0.8) * 3;
          path(`M${i * 3} 0 c ${a} 4 ${-a} 6 ${a * 0.64} ${9 + (i % 2)}`, null, i % 2 ? '#ffc5f4' : '#eafffc', 1.45);
        }
        local(
          0,
          0,
          1 + k * 0.07,
          () => {
            path(
              'M-11 0C-10 -12 10 -12 11 0Q8 4 5 1Q1 4 -2 1Q-7 4 -11 0Z',
              grad(-9, 2, night ? '#aaffee' : '#ffc2ea', '#8c76f5'),
              '#e3fffc',
              1
            );
            path('M-7 -3 Q-5 -6 -2 -6', null, '#ffffffcd', 1.6);
            for (const x of [-3, 3]) eye(x, -1, 1.05);
          },
          0,
          1 - k * 0.05
        );
      });
    },
    octopus(g) {
      const { t } = g;
      const { curve, up } = octopusGeometry(g);
      if (up <= 0) return;
      const at = (u: number) => {
        const p = quadraticPoint(curve, u);
        return [(p.x - g.x) * g.dir, p.y - g.y];
      };
      wake(0, 0, 14, t);
      ctx.beginPath();
      ctx.rect(-60, -65, 120, 65);
      ctx.clip();
      for (let i = 0; i < 3; i++)
        for (let j = 0; j <= 56; j++) {
          const u = j / 56,
            [x, y] = at(u);
          dot(x + (i === 2 ? 3 : 0) * (1 - u), y, [10, 8.7, 5.2][i] * (1 - u * 0.72), ['#592f73', '#b963d4', '#ff9fbf'][i]);
        }
      for (let i = 1; i <= 8; i++) {
        const u = i / 9,
          [x, y] = at(u);
        oval(x + 3.4 * (1 - u), y, 3 - 1.6 * u, 1.9 - 0.83 * u, '#ffe9cc', 0.23, '#ae426b', 0.7);
        oval(x + 3.4 * (1 - u), y, 1.6 - u, 0.74, '#da6485', 0.23);
        dot(x - 5 * (1 - u), y - 1, 1.1, '#e197ff');
      }
    },
    worm({ t }) {
      contact(13, 0);
      const h = 44 * Math.min(1, t / 60, (240 - t) / 60),
        k = sin(t * 0.06) * 8;
      oval(0, 0, 12, 3, '#9b5742');
      ctx.save();
      ctx.beginPath();
      ctx.rect(-40, -80, 80, 81);
      ctx.clip();
      for (let i = 8; i >= 0; i--) {
        const u = i / 8,
          x = k * (1 - u) ** 2,
          y = -h * (1 - u) + 2;
        if (i) {
          oval(x, y, 7.8, 6.8, grad(y - 5, y + 5, '#ffb991', '#fd6f71'), 0, '#ad435c', 1);
          oval(x - 4, y, 1.3, 1, '#ffd7bc');
        } else {
          oval(x, y, 10, 9, grad(y - 8, y + 7, '#ffc399', '#ff7775'), 0, '#a63654', 1.3);
          for (const s of [-1, 1]) {
            dot(x + 4 * s, y - 1, 3.8, white);
            eye(x + 4 * s + sin(t * 0.04), y - 1, 2.1);
          }
          local(x, y, 1, () => path('M-3 4Q0 7 3 4', null, navy, 1.1));
        }
      }
      ctx.restore();
      for (let i = 0; i < 9; i++) oval(-12 + i * 3, 1 + sin(i) * 1.5, 2.5, 1.6, i % 2 ? '#ffcd72' : '#d99b58');
    },
    turtle({ t }) {
      contact(18, 6);
      const k = sin(t * 0.08);
      for (const s of [-1, 1]) {
        oval(s * (8 + k * 3), 5, 5, 3.4, '#61b34e', -0.4 * s, navy, 1);
        oval(s * (8 - k * 3), 3, 5, 2.8, '#2b8c5c', 0.4 * s, navy, 1);
      }
      oval(15, -2, 7.9, 6.8, '#91d851', -0.18, '#27664a', 1.2);
      eye(17, -4, 1.8);
      path('M18 0Q20 2 22 -1', null, '#27584a', 0.84);
      path('M-16 0C-15 -16 8 -19 13 0Z', grad(-12, 1, '#afd94b', '#10945d'), '#245a53', 1.6);
      path('M-13 -6L-7 -4L-5 0M-7 -4L-5 -9L-8 -11M-5 -9H2L5 -12M2 -9L5 -4L11 -5M5 -4L3 0', null, '#16735c', 1.3);
      path('M-16 0Q-3 -2 14 0Q12 6 -4 5Q-16 5 -16 0Z', '#ffe196', '#276849', 1.3);
      line('#fff5b0', 1.2, -11, -1, 8, -1);
    },
    crab(g) {
      littleCrab(g.t, false, g.variant, g.scare);
    },
    partyCrab(g) {
      littleCrab(g.t, true, undefined, g.scare);
    },
    castle({ fall, t }) {
      const k = 1 - 0.85 * Math.min(1, fall / 30);
      contact(40, 1);
      local(
        0,
        0,
        1,
        () => {
          if (k > 0.2) {
            line('#75494c', 1.8, 0, -18, 0, -46);
            path(`M1 -46q8 ${sin(t * 0.08) * 3} 16 4L1 -36Z`, coral, '#982438', 0.8);
          }
          for (const x of [-23, 23, 0])
            local(
              x,
              0,
              x ? 1 : 1.26,
              () => {
                path(
                  'M-12 0L-9 -31H-11V-40H-6V-35H-2V-40H2V-35H6V-40H11V-31H9L12 0Z',
                  grad(-40, 0, '#ffdf86', '#f4bd57', '#cb793a'),
                  '#985335',
                  1.4
                );
                path('M6 -34V-39H10V-31H8L11 0H5Z', '#b965373e');
                line('#fff3bc', 2, -9, -31, 9, -31);
                if (x) rect(-3, -25, 6, 9, '#944934', 3);
                else path('M-5 0V-12A5 5 0 0 1 5 -12V0Z', '#7e4134', '#ffe4a0', 1.4);
                for (let i = 0; i < 18; i++) dot(sin(i * 55) * 8, -4 - i * 1.35, 0.67, i % 2 ? '#f9df97' : '#a75b352e');
              },
              0,
              x ? 1 : 0.64
            );
        },
        0,
        k
      );
      for (let i = 0; i < 17; i++) oval(-38 + i * 4.6, sin(i) * 1.1, 2.8, 1.6, i % 2 ? '#efb45e' : '#ffce77');
    },
    seal({ t, snort }) {
      contact(27, 6);
      const lift = snort ? sin((snort / 40) * PI) * 10 : 0;
      path('M-19 1 Q-30 -12 -36 -6 Q-37 -2 -29 1 Q-40 1 -36 5 Q-32 10 -18 5Z', '#7294bb', navy, 1.2);
      oval(-3, -1, 24, 8 + sin(t * 0.04), grad(-9, 6, '#b3d4e4', '#6692bb'), 0, navy, 1.3);
      oval(1, 3, 14, 4, '#e1f4ef');
      oval(4, 4, 9, 3.5, '#6592b8', -0.33, navy, 1);
      for (let j = 0; j < 5; j++) dot(-16 + j * 4, -3 + cos(j * 3), (j % 2) + 0.8, '#527ba5');
      local(19, -6 - lift, 1, () => {
        oval(0, 0, 11, 10, '#b6d5e0', 0, navy, 1.35);
        oval(5, 3, 8, 5.4, '#f1ffff');
        oval(10, 0, 3.2, 2.1, navy);
        if (snort) eye(2, -2, 2.1);
        else {
          path('M-2 -2Q1 1 4 -2', null, navy, 1.4);
          for (let i = 0; i < 2; i++)
            local(14 + i * 6, -12 - 9 * i + sin(t * 0.055) * 2, 0.66 + i * 0.28, () => path('M-3 -3H3L-3 3H3', null, navy, 1.8));
        }
        for (let j = -1; j < 2; j++) line('#3e5874', 0.7, 7, 3 + j * 1.4, 17, 3 + j * 3);
      });
    },
    clam({ opening, t, pearl }) {
      const k = Math.max(0, Math.min(1, opening / 18, (150 - opening) / 18));
      contact(16, 3);
      local(
        0,
        -3,
        1,
        () => {
          path(
            'M0 0 C-9 0 -21 -7 -12 -12 Q-12 -18 -6 -16 Q0 -23 6 -16 Q13 -18 12 -12 C21 -7 10 0 0 0Z',
            grad(-18, 1, '#ffd3f4', '#c68adb', '#7451ad'),
            '#663a80',
            1.4
          );
          for (let i = -2; i <= 2; i++) line('#a456aa', 1.1, 0, 0, i * 5.2, -16 + i * i * 1.3);
        },
        0,
        0.35 + 0.72 * k
      );
      oval(0, -1, 15, 5, grad(-6, 4, '#fac7e9', '#ac5ca6'), 0, '#653d77', 1.25);
      oval(0, -2, 13, 3, '#ffc8ee');
      if (k > 0 && pearl) {
        const y = -2 - k * 6;
        glow(0, y, k * 11, '#ffffff8c');
        oval(0, y, 5.7 * k, 5.7 * k, grad(y - 6, y + 6, '#fff', '#fcffe7', '#89dcec'), 0, '#9277a8', 0.8);
        glint(-4, y - 4, k * 4, t);
      }
    },
    starfish({ turn, angle }) {
      const p = turn / 120;
      contact(18, 3);
      local(
        0,
        0,
        1,
        () => {
          const d = new Path2D();
          for (let i = 0; i < 5; i++) {
            const a = (i * TAU) / 5 - PI / 2,
              b = i ? 0 : 0.22 * sin(p * PI * 6) * sin(p * PI);
            d.lineTo(7 * cos(a - 0.63), 7 * sin(a - 0.63));
            d.bezierCurveTo(
              22 * cos(a + b - 0.14),
              22 * sin(a + b - 0.14),
              22 * cos(a + b + 0.14),
              22 * sin(a + b + 0.14),
              7 * cos(a + 0.63),
              7 * sin(a + 0.63)
            );
          }
          d.closePath();
          paint(grad(-14, 14, '#ffaf3d', '#ff7047', '#f43c67'), '#a02749', 1.3, d);
          for (let i = 0; i < 5; i++)
            local(
              0,
              0,
              1,
              () => {
                for (let j = 0; j < 3; j++) dot(0, -5 - j * 3.1, 1.4 - j * 0.22, '#ffdf8d');
              },
              (i * TAU) / 5
            );
          dot(0, 0, 2.5, '#ffca73');
        },
        angle + p * p * (3 - 2 * p) * PI * 0.5
      );
    },
    hermitCrab({ t, hiding }) {
      contact(18, 7);
      const k = hiding === 0 ? 1 : hiding < 12 ? 1 - hiding / 12 : Math.max(0, (hiding - 110) / 70);
      oval(-3, -4, 13, 12, grad(-15, 8, '#fff7b4', '#ffa658', '#d25455'), 0, '#803547', 1.3);
      path('M6 4C-19 10 -17 -14 -3 -12C8 -11 4 2 -4 0C-11 -2 -6 -10 -2 -6', null, '#a74148', 2.2);
      path('M-12 -9Q-8 -15 0 -13', null, '#fff3b7', 1.6);
      if (k > 0)
        local(6, -1, k, () => {
          for (let i = 0; i < 3; i++) line('#a52a3e', 2.1, i * 3 - 3, 1, i * 4 - 7, 8 + sin(t * 0.16 + i) * 1.6);
          oval(3, 1, 7, 5.5, coral, 0, '#8a293c', 1);
          for (const x of [3, 9]) {
            line(coral, 2, x, -1, x, -8);
            dot(x, -8, 3, white);
            eye(x + 0.3, -8, 1.8);
          }
          path('M9 5Q6 1 12 -3L13 0L16 -2Q19 5 9 5Z', coral, '#962d40', 1);
        });
    },
    bats({ t }) {
      for (let i = 0; i < 3; i++)
        local(-30 * i + sin(t * 0.06 + i * 2.1) * 8, sin(t * 0.08 + i * 1.7) * 16 + i * 10, 1, () => {
          const k = sin(t * 0.4 + i * 1.1);
          for (const s of [-1, 1])
            local(
              0,
              0,
              s,
              () => {
                path(
                  `M1 -2 Q8 ${-9 - k * 5} 17 ${-3 - k * 9} Q13 ${-3 - k * 4} 12 ${-k * 4 + 1} Q7 ${-2 - k * 3} 6 3 Q4 1 1 5Z`,
                  '#432678',
                  '#af9ff9',
                  1
                );
                path(`M1 -1L8 ${-5 - 4 * k} L12 ${1 - 4 * k} M8 ${-5 - 4 * k}L6 2`, null, '#161943', 1);
              },
              0,
              1
            );
          path('M-3 -1L-4 -8L0 -5L4 -8L3 -1Q3 10 0 6Q-3 5 -3 -1Z', '#151936', '#a492df', 0.7);
          dot(-1.6, -2, 1, '#ffb646');
          dot(1.6, -2, 1, '#ffb646');
        });
    },
    hedgehog({ t }) {
      contact(16, 6);
      for (const s of [-1, 1]) oval(s * 8 + 2 * sin(t * 0.2 + s), 5, 4, 2.4, '#65364c');
      const d = new Path2D();
      d.moveTo(-14, 4);
      for (let i = 0; i <= 22; i++) {
        const a = PI + (i * PI) / 22;
        d.lineTo(-2 + (i % 2 ? 14 : 18) * cos(a), 2 + (i % 2 ? 12 : 17) * sin(a));
      }
      d.closePath();
      paint(grad(-14, 3, '#994d46', '#5a2c43'), navy, 1.3, d);
      for (let i = 0; i < 6; i++) line('#f2ab70', 1.3, -13 + i * 3, -5 - 4 * sin(0.46 * i), -11 + i * 3, -3 - 4 * sin(0.46 * i));
      path('M-11 1Q0 3 3 -6Q9 -12 14 -4L20 0Q15 7 -3 5Q-10 5 -11 1Z', '#ffe4aa', '#673443', 1);
      dot(4, -6, 3, '#d0815a');
      dot(4, -6, 1.65, '#ffb9a2');
      eye(11, -3, 1.9);
      dot(19, -1, 2.7, navy);
      oval(9, 0.5, 2, 1, '#ff9970');
    },
    fireworks({ t }) {
      for (let j = 0; j < 3; j++) {
        const u = ((t + j * 110) % 360) / 360,
          r = 8 + 25 * u,
          col = ['#ffd555', '#ff8bb3', '#78fff4'][j];
        alpha(0.92 * sin(u * PI), () =>
          local((j - 1) * 17, j === 1 ? -13 : 5, 1, () => {
            glow(0, 0, r, col + '60');
            for (let i = 0; i < 12; i++)
              local(
                0,
                0,
                1,
                () => {
                  const rr = r * (i % 2 ? 0.83 : 1);
                  path(`M${rr * 0.45} 0 Q${rr * 0.77} -1 ${rr} 1`, null, col, 1.4);
                  dot(rr, 1, 1.25, white);
                  dot(rr * 0.26, -0.5, 0.9, col);
                  if (!(i % 3)) star(rr + 3, 1, 2.2, white);
                },
                (i * PI) / 6 + j * 0.3
              );
          })
        );
      }
    },
    heartBirds({ t }) {
      for (const [x, y] of [
        [0, -7],
        [-25, 8],
      ])
        local(x, y, 0.8, () => wing(t * 0.08 + x, true));
      for (let i = 0; i < 4; i++)
        alpha(1 - 0.12 * i, () =>
          local(
            -45 - 17 * i,
            sin(t * 0.025 + i) * 7,
            1 - i * 0.085,
            () => {
              path('M0 6 C-13 -2 -5 -10 0 -5 C5 -10 13 -2 0 6Z', grad(-6, 4, '#ffadb6', '#f53975'), '#b62b63', 1);
              oval(-3, -3, 1.4, 0.85, white, -0.55);
            },
            0.15 * cos(i + t * 0.03)
          )
        );
    },
    rainbow({ t }) {
      for (const [i, c] of ['#ff5152', '#ff9136', '#ffdb40', '#58d86f', '#34bceb', '#7f6ce5'].entries()) {
        ctx.beginPath();
        ctx.arc(0, 8, 47 - 3.5 * i, PI, TAU);
        paint(null, c, 3.8);
      }
      path('M-54 9Q-57 2 -49 1Q-44 -9 -36 0Q-25 -1 -26 9Z', white, '#72bade', 1);
      oval(40, 12, 14, 11, grad(1, 20, '#675299', '#272550'), 0, navy, 1.2);
      rect(26, 3, 28, 5, navy, 2);
      for (let i = 0; i < 6; i++) oval(31 + i * 3.7, 3 - 4 * sin(i * 0.65), 3.7, 2.9, '#ffdf40', 0.38 * sin(i), '#ad671c', 1);
      for (const x of [-45, -29]) {
        line('#1b8163', 1.6, x, 14, x + 4, 24);
        for (let j = 0; j < 3; j++) dot(x + cos(PI * 0.5 * j) * 4, 15 - 4 * sin(PI * 0.5 * j), 4, '#25bd77');
        dot(x, 15, 2, '#b1e878');
      }
      glint(36, -5, 6, t);
      glint(-29, -25, 6, t + 39);
      glint(49, 4, 5, t + 104);
    },
    bunny({ t }) {
      const k = sin(t * 0.12);
      contact(18, 6);
      for (const s of [-1, 1]) oval(10 * s - k * 2 * s, 4, 7, 3, white, 0, navy, 1);
      dot(-15, -4, 5.5, white);
      oval(-3, -4, 12, 9, grad(-13, 6, '#fffefa', '#f4e3e7', '#c698bc'), 0, navy, 1.2);
      for (const s of [-1, 1])
        local(
          11 + s * 3,
          -12,
          1,
          () => {
            oval(0, -6, 4, 11, white, 0, navy, 1.1);
            oval(0, -7, 2, 7, '#ffabc1');
          },
          s * 0.27 + k * 0.074
        );
      oval(10, -6, 10, 9, white, 0, navy, 1.3);
      eye(12, -7, 2.1);
      dot(19, -5, 1.5, '#de6789');
      oval(8, -3, 2.4, 1.2, '#ffbbc6');
      path('M14 -2 Q16 0 18 -3', null, navy, 0.9);
      path('M3 0L-3 -3L-2 4L4 1L8 4L9 -2Z', coral, '#b63c61', 1);
      dot(3, 1, 2, amber);
    },
    fireflies({ t }) {
      for (let i = 0; i < 13; i++) {
        const x = sin(i * 2.4) * 37 + sin(t * 0.008 + i) * 6,
          y = cos(i * 1.7) * 19 + sin(t * 0.012 + i * 2) * 4;
        const k = 0.5 + 0.5 * sin(t * 0.015 + i);
        glow(x, y, 6 + 6 * k, '#d9ff4f91');
        for (const s of [-1, 1]) oval(x + s * 1.65, y - 2, 1, 2, '#eeffda9d', s * 0.69);
        dot(x, y, 1.3 + 0.94 * k, '#edff86');
        dot(x, y, 1.1, white);
      }
    },
    pumpkins({ t }) {
      contact(39, 1);
      for (const [x, y, size] of [
        [-23, -7, 0.7],
        [21, -8, 0.8],
        [-1, -12, 1],
      ])
        local(x, y, size, () => {
          path('M-2 -10L-5 -19L1 -20L2 -10Z', '#539547', '#683c38', 1.4);
          path('M0 -14Q8 -22 13 -18 Q10 -12 0 -14Z', '#82bc46', '#3a733e', 1);
          for (const i of [-1, 1, 0])
            oval(8 * i, 0, 9, 12 - abs(i), grad(-12, 11, '#ffcb41', '#ff7b12', '#d14424'), 0.23 * i, '#8e3724', 1.2);
          for (const s of [-1, 1])
            local(
              5 * s,
              -3,
              1,
              () => {
                path('M-3 2L0 -4L3 2Z', '#fff07a', '#6e2643', 1.5);
              },
              s * 0.24
            );
          path('M-10 2 L-5 4V6H-2V4L5 4L10 2Q2 15 -10 2Z', '#fff07a', '#7f2942', 1.25);
          alpha(0.6 + 0.25 * sin(t * 0.03 + x), () => glow(0, 0, 9, '#ffe1299c'));
        });
    },
    santa({ t }) {
      path('M5 0Q50 8 93 -4', null, amber, 1.3);
      for (const x of [43, 82])
        local(x, 0, 1, () => {
          for (const s of [-1, 1]) {
            const k = sin(t * 0.08 + x) * s * 4;
            line('#cd8547', 3, 7 * s, -4, 5 * s + k, 7 + k, 5 * s + 3 + k, 10 + k);
            dot(5 * s + 3 + k, 10 + k, 1.75, navy);
          }
          oval(0, -5, 13, 6.8, '#b66a40', 0, navy, 1);
          path('M4 -7L9 -16Q17 -22 20 -10Q23 -5 11 -7L9 -2Z', '#e59751', navy, 1);
          line('#e9b46b', 2, 12, -16, 9, -26, 4, -29);
          line('#e9b46b', 2, 10, -22, 14, -28);
          eye(14, -14, 1.55);
          dot(20, -10, 2.5, coral);
          glow(20, -10, 7, '#ff815568');
          line(coral, 2, 7, -10, 12, -8);
          dot(12, -7, 2, amber);
          oval(-12, -7, 4, 2.5, white, 0.6);
        });
      oval(-23, -10, 10, 12, '#32946e', -0.25, navy, 1.4);
      line(amber, 2, -30, -16, -16, -15);
      oval(-5, -10, 10, 12, coral, 0, navy, 1.2);
      dot(-4, -23, 7, '#ffbc88');
      path('M-11 -23 Q-5 -18 3 -23 Q6 -13 -3 -13 Q-13 -13 -11 -23Z', white);
      eye(-1, -24, 1.2);
      dot(2, -22, 1.8, '#de5145');
      path('M-13 -27L-8 -38L4 -28Z', coral, navy, 1);
      line(white, 3, -12, -27, 4, -27);
      dot(-8, -38, 3, white);
      path('M-30 -8 Q6 3 17 -10 L12 8H-24Z', '#d62843', navy, 1.5);
      path('M-30 -8Q6 3 17 -10 M-31 13H14Q24 11 20 4', null, '#ffda57', 2.4);
      for (const x of [-17, 6]) line(amber, 2, x, 8, x + 2, 12);
      star(-4, 2, 5, white);
      glint(-37, 5, 4.6, t);
    },
    snowman() {
      contact(22, 5);
      for (const s of [-1, 1]) {
        line('#804136', 2.3, 9 * s, -22, 29 * s, -29, 32 * s, -35);
        line('#804136', 2.3, 29 * s, -29, 35 * s, -29);
      }
      for (const [y, r] of [
        [-7, 17],
        [-23, 13],
        [-37, 10],
      ]) {
        oval(0, y, r, r * 0.83, grad(y - r, y + r, '#fff', '#f8ffff', '#8bccef'), 0, '#2c5079', 1.3);
      }
      for (const y of [-21, -13, -5]) eye(1, y, 1.9);
      for (const s of [-1, 1]) {
        eye(4 * s, -38, 1.55);
        oval(6 * s, -34, 2, 1, '#ffa0aa');
      }
      poly('#fa7a23', 0, -37, 14, -34, 0, -33);
      rect(-10, -32, 20, 6, '#e62949', 2, navy, 1);
      rect(4, -30, 6, 14, coral, 1, '#b33048', 0.8);
      for (const y of [-27, -21]) rect(4, y, 6, 2, '#ffdc3d');
      local(
        0,
        -44,
        1,
        () => {
          rect(-9, -12, 18, 13, navy, 2);
          rect(-9, -6, 18, 5, coral);
          rect(-14, -2, 28, 4, navy, 2);
          dot(7, -4, 2.6, '#51bf72');
          dot(10, -7, 2.2, '#8ee676');
          dot(10, -3, 1.9, '#f48044');
        },
        0.13
      );
    },
  };
  function littleCrab(t: number, party: boolean, variant: CrabVariant = 'red', scare = 0) {
    const body = { red: '#ff493f', blue: '#3187c7', purple: '#9b65b7', olive: '#7c8751', gold: '#edc64f' }[variant];
    const red = '#a22140',
      shell = grad(-9, 8, '#ffb378', body, body);
    contact(18, 8);
    const moving = party || sin(t * 0.05) > -0.2;
    for (const s of [-1, 1])
      local(
        0,
        0,
        s,
        () => {
          for (let i = 0; i < 3; i++) {
            const v = moving ? sin(t * 0.6 + i * 1.5) * 2 : 0;
            line(red, 2.8, 5 + i * 2, 3, 10 + i * 3, 3 + i * 0.55, 9 + i * 3 + v, 9 - v);
            line(coral, 1.25, 5 + i * 2, 3, 10 + i * 3, 3 + i * 0.55);
          }
          line(red, 4, 11, 0, 17, -6);
          local(
            17,
            scare ? -12 : -6,
            1,
            () => {
              path('M0 5C-6 4 -8 -2 -2 -9L0 -3 5 -8Q10 1 0 5Z', grad(-7, 4, '#ff9251', '#f6363b'), red, 1.2);
              path('M-4 -1Q-5 -3 -3 -5', null, '#ffcd95', 1.4);
              poly('#ffdc97', -2, -8, -1, -5, -4, -5);
              poly('#ffdc97', 2, -5, 5, -7, 6, -4);
            },
            0.47 + 0.31 * sin(t * 0.15)
          );
        },
        0,
        1
      );
    oval(0, 0, 14, 8.5, shell, 0, red, 1.35);
    for (const s of [-1, 1]) {
      oval(s * 4.8, -7, 3.75, 4.25, white, 0, red, 1);
      eye(s * 4.55 + 0.45, -7, 2.1);
      oval(s * 8, -0.4, 2.35, 1.25, '#ffa38b');
    }
    path('M-3 1Q0 5 3 1', null, '#7c1d3e', 1.4);
    if (party) {
      local(
        -1,
        -12,
        1,
        () => {
          path('M-8 0L0 -22L8 0Z', '#9963ed', navy, 1.2);
          path('M-5 -7L4 -11M-2 -14L2 -16', null, amber, 2.7);
          line('#4edee5', 2.8, -8, 0, 8, 0);
          dot(0, -22, 3.2, amber);
        },
        -0.16
      );
      for (let i = 0; i < 10; i++)
        local(
          (i % 2 ? 1 : -1) * (12 + i * 1.6),
          -34 + ((t * 0.14 + i * 17) % 19),
          1,
          () => rect(-1, -2, 2, 4, [coral, amber, '#8963e8', '#5ddfdb'][i % 4]),
          t * 0.04 + i
        );
    }
  }

  return (g: Gimmick, sea: boolean, rng: Rng) => {
    if (g.type === 'kite') {
      if (g.cut) drawKite(ctx, g, { sea, dark: navy, rng });
      else revisions.kite(g, sea);
      return;
    }
    const sinking = g.type === 'cruise' && g.sinking ? g.sinking.elapsed / 150 : 0;
    if (sinking) {
      ctx.beginPath();
      ctx.rect(g.x - 140, g.y - 110, 280, 116);
      ctx.clip();
    }
    // The discriminant picks the painter with this exact state's fields.
    const draw = revisions[g.type] as (state: Gimmick) => void;
    local(g.x, g.y + 85 * sinking, g.dir || 1, () => draw(g), sinking * g.dir * 0.48, 1);
  };
}
