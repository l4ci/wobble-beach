import { GROUND } from '../config/constants';
import type { Rng } from '../sim/rng';
import { retain, rnd, type FxState } from './state';

const SAND_COLORS = ['#a9742c', '#c9953f', '#fff1c2', '#8a5a1e'];

export function spawnParticles(st: FxState, rng: Rng, enabled: boolean, x: number, y: number, color: string, n: number): void {
  if (!enabled) return;
  for (let i = 0; i < n; i++) {
    const a = rng.next() * Math.PI * 2, s = 2 + rng.next() * 4;
    st.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 30 + rng.next() * 20, color });
  }
}

export function sandSpray(st: FxState, rng: Rng, enabled: boolean, x: number, n: number, big: boolean): void {
  if (!enabled) return;
  for (let i = 0; i < n; i++) {
    const sd = rng.next() < 0.5 ? -1 : 1;
    st.particles.push({ x: x + sd * rnd(rng, 10, 30), y: GROUND - rnd(rng, 0, 6), vx: sd * rnd(rng, 1.5, 4.5), vy: -rnd(rng, 2, 5.5), life: rnd(rng, 22, 36),
      color: SAND_COLORS[Math.floor(rng.next() * 4)]!, size: rnd(rng, 2.5, 4.5), sand: true });
  }
  if (big) st.puffs.push({ x, t: 0 });
}

export function spawnSplash(st: FxState, rng: Rng, enabled: boolean, x: number, y: number, scale = 1): void {
  if (!enabled) return;
  const k = Math.sqrt(scale);   // flight height and width grow with the square of the start speed
  for (let i = 0; i < 10; i++) st.particles.push({ x, y, vx: rnd(rng, -2.5, 2.5) * k, vy: rnd(rng, -5, -1) * k, life: 25 * k, color: '#bfe8ff', scale, scenery: true });
}

/** One whale-spout droplet (shared by the whale gimmick tick and the whale click). Caller checks the particles flag. */
export function whaleBlowParticle(st: FxState, rng: Rng, gx: number, gy: number, scale = 1): void {
  const k = Math.sqrt(scale);
  st.particles.push({ x: gx + (6 + rnd(rng, -3, 3)) * scale, y: gy - 14 * scale, vx: rnd(rng, -0.6, 0.6) * k, vy: -rnd(rng, 2.5, 4) * k, life: 24 * k, color: 'rgba(230,245,255,.85)', scale, scenery: true });
}

export function updateParticles(st: FxState): void {
  for (const p of st.particles) {
    p.x += p.vx; p.y += p.vy; p.vy += 0.2; p.life--;
    const fl = p.floor ?? GROUND + 2;
    if (p.size && p.y > fl) { p.y = fl; p.vy = 0; p.vx *= 0.6; if (p.drop) p.life = Math.min(p.life, 4); }   // water drops vanish on impact
  }
  retain(st.particles, p => p.life > 0);
  for (const r of st.ripples) r.t++;
  retain(st.ripples, r => r.t < 40);
  for (let i = 0; i < 2; i++) if (st.flagFlapT[i]! > 0) st.flagFlapT[i]!--;
  if (st.sunFlash > 0) st.sunFlash--;
  for (const q of st.puffs) q.t++;
  retain(st.puffs, q => q.t < 24);
}
