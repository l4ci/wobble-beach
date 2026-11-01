import { GROUND, W } from '../config/constants';
import type { GameMode } from '../config/rules';
import type { Rng } from '../sim/rng';
import type { MatchState } from '../sim/types';
import type { Streak } from '../storage/types';
import { drawFittedLabel, inkText, uiK } from './text';
import type { View } from './view';

export interface ScoreFx { idx: number; t: number }
export interface ZoomFx { text: string; color: string; t: number; hold?: boolean }
export interface HudState {
  message: string; msgTimer: number; reason: string; reasonTimer: number;
  scoreFx: ScoreFx | null; zoomFx: ZoomFx | null;
}
export interface HudRules {
  mode: GameMode; ballR: number; /** effective sets (R.effSets) */ sets: number; twoHumans: boolean; levelName: string;
}
/** Everything the HUD reads; `Scene` extends this. */
export interface HudScene {
  view: View; match: MatchState; rules: HudRules; hud: HudState; names: [string, string]; streak: Streak | undefined; rng: Rng;
}

export function drawHUD(ctx: CanvasRenderingContext2D, s: HudScene): void {
  const { view, match, rules, hud, names, rng } = s;
  const { ball, blobs, stats } = match;
  const { scoreFx, zoomFx, reasonTimer, reason, msgTimer, message } = hud;
  if (match.phase === 'menu' || match.phase === 'tourney') return;
  // Spielstand: wandert nach oben und wächst, wenn über dem Feld Platz ist
  const extra = Math.max(0, -view.y0);
  const k = Math.min(1.7, 1 + extra / 350);
  ctx.save();
  ctx.translate(W / 2, Math.min(0, view.y0) * 0.9 + 48); ctx.scale(k, k);
  ctx.textBaseline = 'top';
  ctx.font = '50px "Luckiest Guy", "Arial Black", Impact, sans-serif';
  // Zahlen fest links/rechts vom Doppelpunkt, Namen zentriert darunter
  const cols = [-58, 58];
  ctx.textAlign = 'center';
  inkText(ctx, ':', 0, 0, '#fff');
  for (let i = 0; i < 2; i++) {
    ctx.save();
    if (scoreFx && scoreFx.idx === i) {        // Zahl des Punktgewinners pulsiert & wackelt
      const f = scoreFx.t / 22;
      ctx.translate(cols[i] + (rng.next() - 0.5) * 6 * f, 24 + (rng.next() - 0.5) * 6 * f); ctx.scale(1 + 0.45 * f, 1 + 0.45 * f); ctx.translate(-cols[i], -24);
    }
    inkText(ctx, String(match.score[i]), cols[i], 0, scoreFx && scoreFx.idx === i ? blobs[i].color : '#fff');
    ctx.restore();
  }
  if (rules.sets > 1) {
    ctx.font = '13px "Luckiest Guy", "Arial Black", Impact, sans-serif';
    inkText(ctx, `SATZ ${match.sets[0] + match.sets[1] + 1} · SÄTZE ${match.sets[0]} : ${match.sets[1]}`, 0, -18, '#fff');
  }
  // Namen: in die Spalte einpassen – erst Schrift verkleinern, bei Bedarf zweizeilig umbrechen
  const labels = [names[0].toUpperCase(), rules.twoHumans ? names[1].toUpperCase() : (rules.mode === 'bots' ? 'BOT 2' : 'BOT') + ' · ' + rules.levelName];
  for (let i = 0; i < 2; i++) {
    ctx.fillStyle = blobs[i].color;
    drawFittedLabel(ctx, labels[i], cols[i], 54, 104);
  }

  if (reasonTimer > 0) {
    ctx.font = '16px "Luckiest Guy", "Arial Black", Impact, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.globalAlpha = Math.min(1, reasonTimer / 20);
    inkText(ctx, reason.toUpperCase(), 0, 80, '#fff'); ctx.globalAlpha = 1;
  }
  ctx.restore();
  // Pfeil, wenn der Ball oben aus dem Bild ist
  if (match.phase === 'play' && ball.y < view.y0 - rules.ballR) {
    const ax = Math.max(view.x0 + 24, Math.min(view.x1 - 24, ball.x)), ay = view.y0 + 16 + Math.sin(match.frame * 0.2) * 3;
    ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax - 13, ay + 18); ctx.lineTo(ax + 13, ay + 18); ctx.closePath(); ctx.stroke(); ctx.fill();
    ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = '#fff';
    ctx.fillText(Math.round((view.y0 - ball.y) / 10) / 10 + ' m', ax, ay + 22);
  }
  if (zoomFx) drawZoomText(ctx, s, zoomFx);
  // Statistik & Serie am Spielende, Serie auf dem Startbildschirm
  if (match.phase === 'over') {
    const k = uiK(view), LH2 = Math.round(22 * k);
    // Hochformat: viel Sand unter dem Feld → Statistik dorthin, statt ans Horizontgedränge
    const statsY = view.y1 > GROUND + 260 ? GROUND + 70 : 345 + (k - 1) * 10;
    ctx.save(); ctx.translate(W / 2, statsY); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.font = `bold ${Math.round(15 * k)}px system-ui, sans-serif`; ctx.lineWidth = 4 * k; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.fillStyle = '#fff';
    const lines: string[] = [];
    if (match.phase === 'over') {
      lines.push(`Längster Ballwechsel: ${stats.longest} Berührungen`);
      lines.push(`Schmetterbälle ${stats.smashes[0]} : ${stats.smashes[1]}   ·   Vierfach-Fehler ${stats.faults[0]} : ${stats.faults[1]}`);
    }
    if (rules.mode === 'bot') { const st = s.streak; if (st && (st.cur || st.best)) lines.push(`Siegesserie: ${st.cur}   ·   Beste: ${st.best}   (${rules.levelName})`); }
    lines.forEach((l, i) => { ctx.strokeText(l, 0, i * LH2); ctx.fillText(l, 0, i * LH2); });
    if (zoomFx && zoomFx.hold && zoomFx.t > 30) drawContinueHint(ctx, s, 0, lines.length * LH2 + 16 * k, 1);
    ctx.restore();
  }
  if (msgTimer > 0) {
    const txt = message;
    ctx.font = '26px "Luckiest Guy", "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    inkText(ctx, txt, W / 2, 188, '#fff');
  }
}
function drawZoomText(ctx: CanvasRenderingContext2D, s: HudScene, z: ZoomFx): void {
  const { view, match } = s;
  // 0-6: klatscht von groß auf Zielgröße · 6-30: wabbelt aus (gedämpfte Schwingung) · 30-84: steht · 84-102: verschwindet spiegelbildlich zum Erscheinen
  const t = z.t; let sx = 1, sy = 1, alpha = 1, rot = 0;
  if (t < 6) { const p = t / 6; const k = 1.9 - 0.9 * p; sx = k; sy = k; alpha = 0.5 + 0.5 * p; }
  else if (t < 30) {
    const p = t - 6, w = Math.exp(-p * 0.14) * Math.sin(p * 0.75);
    sx = 1 + w * 0.35; sy = 1 - w * 0.3; rot = w * 0.05;                 // Jelly-Wabbeln
  }
  let drift = 0;
  if (t >= 84 && !z.hold) { const p = Math.min(1, (t - 84) / 18); const k = 1 + 0.9 * p; sx = k; sy = k; alpha = 1 - p; }
  ctx.save();
  const k = 1 + (uiK(view) - 1) * 0.6, lines0 = z.text.split('\n');
  ctx.font = '64px "Luckiest Guy", "Arial Black", Impact, sans-serif';
  const maxW = Math.max(...lines0.map((l: string) => ctx.measureText(l).width)), avail = (view.x1 - view.x0) - 40;
  const fit = Math.min(k, avail / Math.max(1, maxW));   // nie breiter als der Bildschirm
  ctx.translate(W / 2, 250 + drift - (k - 1) * 20); ctx.rotate(rot); ctx.scale(sx * fit, sy * fit);
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const lines = z.text.split('\n'), LH = 62;
  const m = ctx.measureText(lines[0]), yOff = ((m.actualBoundingBoxAscent || 46) - (m.actualBoundingBoxDescent || 0)) / 2 - (lines.length - 1) * LH / 2; // optische Mitte
  lines.forEach((ln, i) => {
    const y = yOff + i * LH;
    inkText(ctx, ln, 0, y, z.color);
  });
  if (z.hold && t > 30 && match.phase !== 'over') drawContinueHint(ctx, s, 0, yOff + (lines.length - 1) * LH + 40, Math.min(1, (t - 30) / 15));
  ctx.restore();
}
function drawContinueHint(ctx: CanvasRenderingContext2D, s: HudScene, x: number, y: number, alpha: number): void {
  const { view, match, rules } = s;
  // "Press any key"-Stil: blinkt langsam
  const blink = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(match.frame * 0.11));
  ctx.save(); ctx.globalAlpha = alpha * blink; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.font = Math.round(19 * uiK(view)) + 'px "Luckiest Guy", "Arial Black", Impact, sans-serif'; 
  const touchOnly = matchMedia('(hover:none) and (pointer:coarse)').matches, what = rules.mode === 'tournament' ? 'WEITER ZUM SPIELPLAN' : 'FÜR EIN NEUES SPIEL';
  const txt = (touchOnly ? 'TIPPEN ' : 'TIPPEN ODER LEERTASTE ') + what;
  inkText(ctx, txt, x, y, '#fff');
  ctx.restore();
}

export function drawFpsOverlay(ctx: CanvasRenderingContext2D, view: View, fpsShown: number, frameMs: number): void {
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.font = 'bold 12px ui-monospace, Menlo, Consolas, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  const txt = `${fpsShown} FPS · ${frameMs.toFixed(1)} ms`;
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineJoin = 'round'; ctx.strokeText(txt, 10, 10);
  ctx.fillStyle = fpsShown >= 55 ? '#9f9' : fpsShown >= 30 ? '#ffd21f' : '#ff6b6b'; ctx.fillText(txt, 10, 10);
}
