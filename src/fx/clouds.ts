import { W } from '../config/constants';
import type { Rng } from '../sim/rng';
import { cloudFwump } from '../audio/sfx';

export interface Cloud { x: number; y: number; s: number; v: number; img: HTMLCanvasElement; a: number; wob?: number }
export interface Glitter { dx: number; dy: number; w: number; p: number }

export function createGlitter(rng: Rng): Glitter[] {
  return Array.from({ length: 60 }, () => ({ dx: (rng.next() - 0.5) * 360, dy: rng.next() * 18, w: 2 + rng.next() * 4, p: rng.next() * 6.3 }));
}

// Clouds as pre-rendered sprites: soft cumulus with a flat, slightly shaded underside
function makeCloud(rng: Rng): HTMLCanvasElement {
  const cw = 320, ch = 150, c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const g = c.getContext('2d')!;
  const base = ch * 0.72, n = 7 + Math.floor(rng.next() * 5);
  const puffs: { x: number; y: number; r: number }[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), x = 50 + t * (cw - 100) + (rng.next() - 0.5) * 20;
    const peak = Math.sin(t * Math.PI);                          // middle higher than the edges
    const r = 22 + peak * 34 + rng.next() * 14;
    puffs.push({ x, y: Math.max(base - r * 0.55 - peak * 12, r + 1), r });   // never past the sprite edge, else it is cut flat
  }
  // Body: soft spheres
  for (const q of puffs) {
    const rg = g.createRadialGradient(q.x, q.y, q.r * 0.2, q.x, q.y, q.r);
    rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.75, 'rgba(255,255,255,.95)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(q.x, q.y, q.r, 0, Math.PI * 2); g.fill();
  }
  // flat underside
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = '#000'; g.fillRect(0, base + 6, cw, ch - base);
  const soft = g.createLinearGradient(0, base - 6, 0, base + 6); soft.addColorStop(0, 'rgba(0,0,0,0)'); soft.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = soft; g.fillRect(0, base - 6, cw, 12);
  // Shading: blue-grey below, light above
  g.globalCompositeOperation = 'source-atop';
  const sh = g.createLinearGradient(0, 10, 0, base + 6);
  sh.addColorStop(0, 'rgba(255,255,255,0)'); sh.addColorStop(0.55, 'rgba(190,205,230,.25)'); sh.addColorStop(1, 'rgba(140,160,200,.6)');
  g.fillStyle = sh; g.fillRect(0, 0, cw, ch);
  // Highlight from the top right (sun)
  const hl = g.createRadialGradient(cw * 0.62, base - 70, 5, cw * 0.62, base - 70, 160);
  hl.addColorStop(0, 'rgba(255,255,250,.55)'); hl.addColorStop(1, 'rgba(255,255,250,0)');
  g.fillStyle = hl; g.fillRect(0, 0, cw, ch);
  g.globalCompositeOperation = 'source-over';
  return c;
}

export function createClouds(rng: Rng): Cloud[] {
  return Array.from({ length: 4 }, (_, i) => ({ x: (i + rng.next()) * W / 4, y: 40 + rng.next() * 110, s: 0.45 + rng.next() * 0.5, v: 0.03 + rng.next() * 0.05, img: makeCloud(rng), a: 0.8 + rng.next() * 0.2 }));
}

export function updateClouds(clouds: Cloud[], rng: Rng, view: { x0: number; x1: number }): void {
  for (const c of clouds) { c.x += c.v * (0.6 + c.s); if (c.wob! > 0) c.wob!--; if (c.x > view.x1 + 200) { c.x = view.x0 - 200; c.img = makeCloud(rng); } }
}

// Cloud tapped: jelly wobble (damped oscillation) + soft "fwump"
export function pokeCloud(c: Cloud): void {
  c.wob = 40;
  cloudFwump();
}
