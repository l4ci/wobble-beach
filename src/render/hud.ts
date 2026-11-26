import { setHistory } from '../sim/set-history';
import { drawSetDiamonds, drawParticipantBadge, setDiamondLayout } from './set-diamonds';
import { GROUND, W } from '../config/constants';
import type { GameMode } from '../config/rules';
import type { HudState, ZoomFx } from '../game/hud-state';
import { t } from '../i18n';
import { participantLabel, showLocalIdentity, type Participant, type ParticipantLabel } from '../profile/participant-label';
import { labelMark, markHeld } from './participant-marks';
import type { Rng } from '../sim/rng';
import type { MatchState } from '../sim/types';
import type { Streak } from '../config/types';
import { drawFittedLabel, fittedLabelHeight, inkText, uiK } from './text';
import { hudMetrics, type HudMetrics, type HudSize } from './hud-layout';
import type { View } from './view';
import { drawBall } from './ball';
import type { BallStyle } from './ball-styles';

export interface HudRules {
  mode: GameMode; ballR: number; /** effective sets (R.effSets) */ sets: number; twoHumans: boolean; levelName: string; /** Bot difficulty index (S.level) for the label. */ level: number;
}
/** Everything the HUD reads; `Scene` extends this. */
export interface HudScene {
  ballStyle: BallStyle;
  /** Canonical score/result; world coordinates always come from match. */
  resultMatch?: MatchState;
  /** App-local CSS bounds reserved by the shared toolbar, including its shadow. */
  hudObstruction?: { x: number; y: number; right: number; bottom: number };
  view: View; match: MatchState; rules: HudRules; hud: HudState; names: [string, string]; /** Spielerlevel je Seite; null = Gast oder Bot. */ levels: [number | null, number | null]; /** Ländercode je Seite; null = Gast oder Bot (neutrale Flagge). */ countries: [string | null, string | null]; /** Lokale Fortschrittssicht (false im Purist-Modus): blendet das Level aus. */ showLevel: boolean; /** Wiedergabe: Aufzeichnungen tragen keine Profile, das Gast-Verbergen (#467) gilt nur live; #283-Verhalten bleibt. */ replay?: boolean; streak: Streak | undefined; rng: Rng;
  /** Desktop mit Maus: Score und Namen kompakter (#280). Fehlt der Wert, gilt die volle Größe (mobil). */
  hudSize?: HudSize;
}

/** HUD-Beschriftung je Seite: Flagge + `Name (Lv 4)` für Menschen, Roboter + `Name (Schwer)` für Bots (Namen unverändert). */
export function hudLabels(names: [string, string], levels: [number | null, number | null], countries: [string | null, string | null], rules: Pick<HudRules, 'mode' | 'twoHumans' | 'level'>, showLevel: boolean, replay = false): [ParticipantLabel, ParticipantLabel] {
  const humans = ([0, 1] as const).filter(i => !(rules.mode === 'bots' || (i === 1 && !rules.twoHumans)));
  const showIdentity = replay || showLocalIdentity(rules.mode, humans.map(i => levels[i] !== null));
  const side = (i: 0 | 1): ParticipantLabel => {
    const bot = rules.mode === 'bots' || (i === 1 && !rules.twoHumans);
    const p: Participant = bot ? { kind: 'bot', name: names[i], difficulty: rules.level } : { kind: 'human', name: names[i], country: countries[i], level: levels[i] };
    return participantLabel(p, { showLevel, showIdentity });
  };
  return [side(0), side(1)];
}

/** Y der Hinweiszeile: fester Abstand unter dem belegten Namensblock (einzeilig 80, zweizeilig weiter unten). */
export function reasonY(labelH: number, m: HudMetrics = hudMetrics('full')): number { return m.nameY + labelH + m.reasonGap; }

export function drawHUD(ctx: CanvasRenderingContext2D, s: HudScene): void {
  const { view, match, rules, hud, names, rng } = s;
  const result = s.resultMatch ?? match, m = hudMetrics(s.hudSize);
  const { ball, blobs } = match;
  const { stats } = result;
  const { scoreFx, zoomFx, reasonTimer, reason, msgTimer, message } = hud;
  if (match.phase === 'menu' || match.phase === 'tourney') return;
  // Spielstand: wandert nach oben und wächst, wenn über dem Feld Platz ist
  const extra = Math.max(0, -view.y0);
  const k = Math.min(1.7, 1 + extra / 350);
  let scoreY = Math.min(0, view.y0) * 0.9 + 48;
  if (rules.sets > 1 && s.hudObstruction) {
    const scale = view.s * k, scoreTop = view.oy + scoreY * view.s;
    const row = setDiamondLayout(rules.sets, scale, scoreTop);
    const center = view.ox + W / 2 * view.s, halfWidth = row.width * scale / 2 + 1;
    const top = scoreTop + (row.y - row.radius) * scale - 1;
    const bottom = scoreTop + (row.y + row.radius) * scale + 1;
    const toolbar = s.hudObstruction;
    if (center + halfWidth > toolbar.x && center - halfWidth < toolbar.right && bottom > toolbar.y && top < toolbar.bottom) {
      // Keep the row centered above its score and names; move the whole block intact.
      scoreY += (toolbar.bottom + 8 - top) / view.s;
    }
  }
  ctx.save();
  ctx.translate(W / 2, scoreY); ctx.scale(k, k);
  ctx.textBaseline = 'top';
  ctx.font = `${m.scoreSize}px "Luckiest Guy", "Arial Black", Impact, sans-serif`;
  // Zahlen fest links/rechts vom Doppelpunkt, Namen zentriert darunter
  const cols = [-58, 58];
  ctx.textAlign = 'center';
  inkText(ctx, ':', 0, 0, '#fff');
  for (let i = 0; i < 2; i++) {
    ctx.save();
    if (scoreFx && scoreFx.idx === i) {        // Zahl des Punktgewinners pulsiert & wackelt
      const f = scoreFx.t / 22;
      ctx.translate(cols[i] + (rng.next() - 0.5) * 6 * f, m.pulseY + (rng.next() - 0.5) * 6 * f); ctx.scale(1 + 0.45 * f, 1 + 0.45 * f); ctx.translate(-cols[i], -m.pulseY);
    }
    inkText(ctx, String(result.score[i]), cols[i], 0, scoreFx && scoreFx.idx === i ? blobs[i].color : '#fff');
    ctx.restore();
  }
  // 1/2 only help when both players look alike (#339); different colors read from the fill alone.
  const sameColor = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  if (rules.sets > 1) {
    drawSetDiamonds(ctx, setHistory(rules.sets, result.setScores), [result.blobs[0].color, result.blobs[1].color], view.s * k, view.oy + scoreY * view.s, sameColor(result.blobs[0].color, result.blobs[1].color));
  }
  // Namen: in die Spalte einpassen – erst Schrift verkleinern, bei Bedarf zweizeilig umbrechen
  const labels = hudLabels(names, s.levels, s.countries, rules, s.showLevel, s.replay);
  let labelH = m.lineH;
  const badges = rules.sets > 1 && sameColor(result.blobs[0].color, result.blobs[1].color);
  for (let i = 0; i < 2; i++) {
    ctx.fillStyle = blobs[i].color;
    if (badges) drawParticipantBadge(ctx, i, cols[i] + (i === 0 ? -64 : 64), m.nameY);
    // A mark still decoding holds its whole label back, but keeps its room: no frame draws a name without its mark (#1460).
    const mark = labelMark(labels[i].mark), text = labels[i].text;
    const h = markHeld(labels[i].mark) ? fittedLabelHeight(ctx, text, m.nameMaxW, m.label, mark) : drawFittedLabel(ctx, text, cols[i], m.nameY, m.nameMaxW, m.label, mark);
    labelH = Math.max(labelH, h);
  }

  if (reasonTimer > 0) {
    ctx.font = '16px "Luckiest Guy", "Arial Black", Impact, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.globalAlpha = Math.min(1, reasonTimer / 20);
    inkText(ctx, reason.toUpperCase(), 0, reasonY(labelH, m), '#fff'); ctx.globalAlpha = 1;
  }
  ctx.restore();
  // Pfeil, wenn der Ball oben aus dem Bild ist
  if (match.phase === 'play' && ball.y < view.y0 - rules.ballR) {
    const radius = rules.ballR / 2, extent = radius * Math.max(1, s.ballStyle.overlayExtent ?? 1);
    const height = Math.round((view.y0 - ball.y) / 10) / 10 + ' m';
    ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    const half = Math.max(extent + 5, ctx.measureText(height).width / 2 + 2);
    const ax = Math.max(view.x0 + half + 2, Math.min(view.x1 - half - 2, ball.x));
    const tipX = Math.max(view.x0 + 2, Math.min(view.x1 - 2, ball.x));
    let ay = view.y0 + 16 + Math.sin(match.frame * 0.2) * 3;
    // Move the joined shape down intact; its ball remains at the return x, never beside the caret.
    const occupied = [{
      x: W / 2 - 130 * k, right: W / 2 + 130 * k, y: scoreY - 4 * k,
      bottom: scoreY + (reasonTimer > 0 ? reasonY(labelH, m) + 20 : m.nameY + labelH + 4) * k,
    }];
    if (rules.sets > 1) {
      const row = setDiamondLayout(rules.sets, view.s * k, view.oy + scoreY * view.s);
      const rowHalf = row.width * k / 2 + 1 / view.s;
      occupied.push({ x: W / 2 - rowHalf, right: W / 2 + rowHalf,
        y: scoreY + (row.y - row.radius) * k - 1 / view.s,
        bottom: scoreY + (row.y + row.radius) * k + 1 / view.s });
    }
    const toolbar = s.hudObstruction;
    if (toolbar) occupied.push({
      x: (toolbar.x - view.ox) / view.s, right: (toolbar.right - view.ox) / view.s,
      y: (toolbar.y - view.oy) / view.s, bottom: (toolbar.bottom - view.oy) / view.s,
    });
    for (const box of occupied.sort((a, b) => a.bottom - b.bottom)) {
      if (ax + half + 1.5 > box.x && ax - half - 1.5 < box.right &&
        ay + 18 + half * 2 + 18 > box.y && ay - 1.5 < box.bottom) ay = box.bottom + 4;
    }
    const top = ay + 18, bottom = top + half * 2, left = ax - half, right = ax + half, corner = 3;
    ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
    // One outline joins the old caret to a rounded white container, without an internal seam.
    ctx.beginPath(); ctx.moveTo(tipX, ay); ctx.lineTo(ax + 13, top); ctx.lineTo(right - corner, top);
    ctx.quadraticCurveTo(right, top, right, top + corner); ctx.lineTo(right, bottom - corner);
    ctx.quadraticCurveTo(right, bottom, right - corner, bottom); ctx.lineTo(left + corner, bottom);
    ctx.quadraticCurveTo(left, bottom, left, bottom - corner); ctx.lineTo(left, top + corner);
    ctx.quadraticCurveTo(left, top, left + corner, top); ctx.lineTo(ax - 13, top);
    ctx.closePath(); ctx.stroke(); ctx.fill();
    ctx.fillText(height, ax, bottom + 4);
    drawBall(ctx, { ...ball, x: ax, y: top + half }, radius, null, s.ballStyle);
  }
  if (zoomFx) drawZoomText(ctx, s, zoomFx);
  // Statistik & Serie am Spielende, Serie auf dem Startbildschirm
  if (result.phase === 'over') {
    const k = uiK(view), LH2 = Math.round(22 * k);
    // Hochformat: viel Sand unter dem Feld → Statistik dorthin, statt ans Horizontgedränge
    const statsY = view.y1 > GROUND + 260 ? GROUND + 70 : 345 + (k - 1) * 10;
    ctx.save(); ctx.translate(W / 2, statsY); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.font = `bold ${Math.round(15 * k)}px system-ui, sans-serif`; ctx.lineWidth = 4 * k; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.fillStyle = '#fff';
    const lines: string[] = [];
    if (result.phase === 'over') {
      lines.push(t('hud.stats.longest', { n: stats.longest }));
      lines.push(t('hud.stats.smashFault', { a: stats.smashes[0], b: stats.smashes[1], c: stats.faults[0], d: stats.faults[1] }));
    }
    if (rules.mode === 'bot') { const st = s.streak; if (st && (st.cur || st.best)) lines.push(t('hud.stats.streak', { cur: st.cur, best: st.best, level: rules.levelName })); }
    lines.forEach((l, i) => { ctx.strokeText(l, 0, i * LH2); ctx.fillText(l, 0, i * LH2); });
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
  const { view } = s;
  // 0-6: klatscht von groß auf Zielgröße · 6-30: wabbelt aus (gedämpfte Schwingung) · 30-84: steht · 84-102: verschwindet spiegelbildlich zum Erscheinen
  const t = z.t; let sx = 1, sy = 1, alpha = 1, rot = 0;
  if (t < 6) { const p = t / 6; const k = 1.9 - 0.9 * p; sx = k; sy = k; alpha = 0.5 + 0.5 * p; }
  else if (t < 30) {
    const p = t - 6, w = Math.exp(-p * 0.14) * Math.sin(p * 0.75);
    sx = 1 + w * 0.35; sy = 1 - w * 0.3; rot = w * 0.05;                 // Jelly-Wabbeln
  }
  let drift = 0;
  if (t >= 84 && !z.hold) { const p = Math.min(1, (t - 84) / 18); const k = 1 + 0.9 * p; sx = k; sy = k; alpha = 1 - p; }
  if (z.setAnnouncement) {
    ctx.save(); ctx.translate(W / 2, 250); ctx.rotate(rot); ctx.scale(sx, sy); ctx.globalAlpha = alpha;
    drawSetAnnouncement(ctx, view, z);
    ctx.restore(); return;
  }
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
    inkText(ctx, ln, 0, y, z.name !== undefined && ln !== z.name ? '#fff' : z.color);
  });
  ctx.restore();
}
/** Fit the winner separately: even an unbroken name cannot shrink the result line. */
function drawSetAnnouncement(ctx: CanvasRenderingContext2D, view: View, z: ZoomFx): void {
  const name = z.setAnnouncement!.name, result = z.text.split('\n').at(-1)!;
  const avail = view.x1 - view.x0 - 64;
  const font = (size: number) => { ctx.font = `${size}px "Luckiest Guy", "Arial Black", Impact, sans-serif`; };
  font(64);
  let names = [name];
  if (ctx.measureText(name).width > avail) {
    const chars = Array.from(name);
    let split = Math.ceil(chars.length / 2), best = Infinity;
    for (let i = 1; i < chars.length; i++) {
      if (chars[i] !== ' ') continue;
      const balance = Math.abs(i - chars.length / 2);
      if (balance < best) { best = balance; split = i; }
    }
    names = [chars.slice(0, split).join('').trim(), chars.slice(split).join('').trim()];
  }
  const nameSize = Math.min(64, 64 * avail / Math.max(1, ...names.map(n => ctx.measureText(n).width)));
  const resultSize = Math.min(56, 64 * avail / Math.max(1, ctx.measureText(result).width));
  const height = names.length * (nameSize + 6) + resultSize + 12;
  // Fixed center region keeps this clear of score/names above and court controls below.
  const fit = Math.min(1, 190 / height);
  ctx.scale(fit, fit); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  let y = -height / 2;
  font(nameSize);
  for (const line of names) { inkText(ctx, line, 0, y, z.color); y += nameSize + 6; }
  font(resultSize); inkText(ctx, result, 0, y + 6, '#fff');
}

export function drawFpsOverlay(ctx: CanvasRenderingContext2D, view: View, fpsShown: number, frameMs: number): void {
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.font = 'bold 12px ui-monospace, Menlo, Consolas, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  const txt = `${fpsShown} FPS · ${frameMs.toFixed(1)} ms`;
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineJoin = 'round'; ctx.strokeText(txt, 10, 10);
  ctx.fillStyle = fpsShown >= 55 ? '#9f9' : fpsShown >= 30 ? '#ffd21f' : '#ff6b6b'; ctx.fillText(txt, 10, 10);
}
