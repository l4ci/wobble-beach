import type { Rng } from '../sim/rng';
import { retain, rnd, type FxState } from './state';

export function burstConfetti(st: FxState, rng: Rng, enabled: boolean, x: number, y: number, colors: string[], n: number): void {
  if (!enabled) return;
  for (let i = 0; i < n; i++) st.confetti.push({ x, y, vx: rnd(rng, -7, 7), vy: rnd(rng, -13, -4), rot: rnd(rng, 0, 6.3), vr: rnd(rng, -0.25, 0.25), w: rnd(rng, 5, 9), h: rnd(rng, 2.5, 4.5),
    color: colors[Math.floor(rng.next() * colors.length)]!, life: rnd(rng, 140, 220) });
}

export interface ConfettiEnv {
  particlesOn: boolean;
  phase: string;
  /** Frame number of this tick (stepMatch increments it afterwards). */
  tickFrame: number;
  /** Legacy `zoomFx` truthy. */
  zoomActive: boolean;
  view: { x0: number; x1: number; y0: number; y1: number };
  blobs: readonly { color: string; light: string }[];
  /** Host faces, indexed by side like blobs. */
  faces: readonly { kind: string }[];
  /** False for a winner this device does not cheer: the bot or the online opponent beat the player (#2162). */
  celebrates(side: number): boolean;
}

export function updateConfetti(st: FxState, rng: Rng, env: ConfettiEnv): void {
  for (const c of st.confetti) { c.x += c.vx; c.y += c.vy; c.vy += 0.14; c.vx *= 0.985; c.vy *= 0.99; c.rot += c.vr; c.life--; }
  retain(st.confetti, c => c.life > 0 && c.y < env.view.y1 + 20);
  if (env.particlesOn && env.phase === 'over' && env.tickFrame % 4 === 0 && env.zoomActive) {   // keep raining in the winner colour
    const side = env.faces.findIndex(f => f.kind === 'cheer'), win = side >= 0 && env.celebrates(side) ? env.blobs[side] : undefined;
    if (win) st.confetti.push({ x: rnd(rng, env.view.x0, env.view.x1), y: env.view.y0 - 10, vx: rnd(rng, -1, 1), vy: rnd(rng, 1, 2.5), rot: rnd(rng, 0, 6.3), vr: rnd(rng, -0.2, 0.2), w: rnd(rng, 5, 9), h: rnd(rng, 2.5, 4.5),
      color: [win.color, win.light, '#ffffff'][Math.floor(rng.next() * 3)]!, life: 400 });
  }
}
