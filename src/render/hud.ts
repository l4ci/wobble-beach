import { TEAM_W } from '../config/tower';
import { setHistory } from '../sim/set-history';
import { drawSetDiamonds, drawParticipantBadge, setDiamondLayout } from './set-diamonds';
import { GROUND, TICK_HZ, W, LABEL_FONT } from '../config/constants';
import { formatSeconds } from '../config/display-format';
import { catchUpFactor, rallyFactor } from '../sim/side';
import type { GameMode } from '../config/rules';
import type { RunConfig } from '../config/run-bonuses';
import type { HudState, ZoomFx } from '../config/hud-state';
import { t } from '../i18n';
import { participantLabel, showLocalIdentity, type Participant, type ParticipantLabel } from '../profile/participant-label';
import { labelMark, markHeld } from './participant-marks';
import type { Rng } from '../sim/rng';
import type { MatchState } from '../sim/types';
import type { Streak } from '../config/types';
import { drawFittedLabel, fittedLabelHeight, inkText } from './text';
import { playerTextColor } from '../data/colors';
import { hudMetrics, type HudMetrics, type HudSize } from './hud-layout';
import { setViewTransform, uiK, type View } from './view';
import { drawBall } from './ball';
import { withGroupAlpha } from './group-alpha';
import type { BallStyle } from './ball-styles';

export interface HudRules {
  mode: GameMode; ballR: number; /** effective sets (R.effSets) */ sets: number; twoHumans: boolean; levelName: string; /** Bot difficulty index (S.level) for the label. */ level: number; /** net top edge (#1691) and wobble size (#1693) for the court; default when absent */ netTop?: number; blobK?: number; /** time limit in ticks per set (#1695) and catch-up (#1696); off when absent */ timeLimit?: number; catchUp?: boolean; /** speed-up rally (#1697); off when absent */ speedUp?: boolean; /** body size and touches per side in a Bonus Run (#2976); equal sides when absent */ run?: Pick<RunConfig, 'size' | 'touches'>;
}
/** Everything the HUD reads; `Scene` extends this. */
export interface HudScene {
  /** A team match (#3000); `Scene` has its looks. */
  team?: object;
  ballStyle: BallStyle;
  /** Safe-area top inset in app-local CSS pixels, supplied by the app boundary. */
  hudSafeTop?: number;
  /** Lower edge of the performance overlay's line above the score, in app-local CSS pixels (#3068); 0 or absent while it is off. */
  hudLine?: number;
  /** Canonical score/result; world coordinates always come from match. */
  resultMatch?: MatchState;
  /** App-local CSS bounds reserved by the shared toolbar, including its shadow. */
  hudObstruction?: { x: number; y: number; right: number; bottom: number };
  /** The court transform when the HUD draws in the unzoomed `view` (#1559): the ball preview belongs to the ball and follows it. */
  courtView?: View;
  view: View; match: MatchState; rules: HudRules; hud: HudState; names: [string, string]; /** Player level per side; null = guest or bot. */ levels: [number | null, number | null]; /** Country code per side; null = guest or bot (neutral flag). */ countries: [string | null, string | null]; /** Local progress view (false in Purist mode): hides the level. */ showLevel: boolean; /** Replay: recordings carry no profiles, so hiding guests (#467) applies only live; #283 behaviour stays. */ replay?: boolean; streak: Streak | undefined; rng: Rng;
  /** Desktop with a mouse: score and names more compact (#280). Without the value the full size applies (mobile). */
  hudSize?: HudSize;
}

/** HUD label per side: flag + `Name (Lv 4)` for humans, robot + `Name (Hard)` for bots (names unchanged). */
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

/** Y of the hint line: fixed gap below the used name block (80 for one line, lower for two). */
export function reasonY(labelH: number, m: HudMetrics = hudMetrics('full')): number { return m.nameY + labelH + m.reasonGap; }

/** Space between the performance overlay's line and the score block, in CSS pixels. */
const LINE_GAP = 3;

/**
 * Where the score block sits: `scoreY` in HUD units, `k` its scale. It moves up and grows when there is sky above the court.
 * `headroom` is what the set diamonds may use above the score, in CSS pixels: up to the screen edge, or to the line of the performance overlay.
 */
function scoreAnchor(view: View, sets: number, obstruction: HudScene['hudObstruction'], line = 0): { k: number; scoreY: number; headroom: number } {
  const extra = Math.max(0, -view.y0);
  const k = Math.min(1.7, 1 + extra / 350);
  const scale = view.s * k, under = line > 0 ? line + LINE_GAP : 0;
  let scoreY = Math.min(0, view.y0) * 0.9 + 48;
  if (under) scoreY += Math.max(0, under - blockTop(sets, scale, view.oy + scoreY * view.s, under)) / view.s;
  if (sets > 1 && obstruction) {
    const scoreTop = view.oy + scoreY * view.s;
    const row = setDiamondLayout(sets, scale, scoreTop - under);
    const center = view.ox + W / 2 * view.s, halfWidth = row.width * scale / 2 + 1;
    const top = scoreTop + (row.y - row.radius) * scale - 1;
    const bottom = scoreTop + (row.y + row.radius) * scale + 1;
    if (center + halfWidth > obstruction.x && center - halfWidth < obstruction.right && bottom > obstruction.y && top < obstruction.bottom) {
      // Keep the row centered above its score and names; move the whole block intact.
      scoreY += (obstruction.bottom + 8 - top) / view.s;
    }
  }
  return { k, scoreY, headroom: view.oy + scoreY * view.s - under };
}
/** Upper edge of the block in CSS pixels: the set diamonds with their outline, else the score. */
function blockTop(sets: number, scale: number, scoreTop: number, under: number): number {
  if (sets <= 1) return scoreTop;
  const row = setDiamondLayout(sets, scale, scoreTop - under);
  return scoreTop + (row.y - row.radius) * scale - 1;
}

/** Half the block width in HUD units: the name columns at ±58 with 104-wide labels, the 1/2 badges at ±64 beyond. */
const BLOCK_HALF = 130;

/**
 * App-local CSS box of the score block: set diamonds, score, names (two lines at most) and the reason line under them.
 * DOM overlays that share the top of a match keep clear of it (#1719).
 */
export function scoreBlockBox(view: View, size: HudSize | undefined, sets: number, obstruction?: HudScene['hudObstruction'], ruleLine = false, line = 0): { left: number; right: number; top: number; bottom: number } {
  const m = hudMetrics(size), { k, scoreY, headroom } = scoreAnchor(view, sets, obstruction, line);
  const scale = view.s * k, scoreTop = view.oy + scoreY * view.s;
  const cx = view.ox + W / 2 * view.s, half = BLOCK_HALF * scale;
  return {
    left: cx - half, right: cx + half,
    top: blockTop(sets, scale, scoreTop, scoreTop - headroom),
    bottom: scoreTop + (m.nameY + (ruleLine ? 3 : 2) * m.lineH + m.reasonGap + 16) * scale,
  };
}

/** Half the width of two scores with two digits each, in HUD units. */
const DIGITS_HALF = 88;

/** What `scoreBlockBox` holds, row by row: the set diamonds, the score, then the names with the lines under them. The upper rows are narrower than the names, so more fits beside them. */
export function scoreBlockRows(view: View, size: HudSize | undefined, sets: number, obstruction?: HudScene['hudObstruction'], ruleLine = false, line = 0): { left: number; right: number; top: number; bottom: number }[] {
  const box = scoreBlockBox(view, size, sets, obstruction, ruleLine, line), { k, scoreY, headroom } = scoreAnchor(view, sets, obstruction, line);
  const scale = view.s * k, scoreTop = view.oy + scoreY * view.s, namesTop = scoreTop + hudMetrics(size).nameY * scale, cx = (box.left + box.right) / 2;
  const row = (half: number, top: number, bottom: number) => ({ left: cx - half, right: cx + half, top, bottom });
  const score = row(DIGITS_HALF * scale, scoreTop, namesTop), names = { ...box, top: namesTop };
  return sets > 1 ? [row(setDiamondLayout(sets, scale, headroom).width * scale / 2 + 1, box.top, scoreTop), score, names] : [score, names];
}

export function drawHUD(ctx: CanvasRenderingContext2D, s: HudScene): void {
  const { view, match, rules, hud, names, rng } = s;
  const result = s.resultMatch ?? match, m = hudMetrics(s.hudSize);
  const { blobs } = match;
  const { stats } = result;
  const { scoreFx, zoomFx, reasonTimer, reason, msgTimer, message } = hud;
  if (match.phase === 'menu' || match.phase === 'tourney') return;
  // Score: moves up and grows when there is room above the court
  const { k, scoreY, headroom } = scoreAnchor(view, rules.sets, s.hudObstruction, s.hudLine);
  ctx.save();
  ctx.translate(W / 2, scoreY); ctx.scale(k, k);
  ctx.textBaseline = 'top';
  ctx.font = LABEL_FONT(m.scoreSize);
  // Numbers fixed left/right of the colon, names centred below
  const cols = [-58, 58];
  ctx.textAlign = 'center';
  inkText(ctx, ':', 0, 0, '#fff');
  for (let i = 0; i < 2; i++) {
    ctx.save();
    if (scoreFx && scoreFx.idx === i) {        // The point winner's number pulses & wobbles
      const f = scoreFx.t / 22;
      ctx.translate(cols[i] + (rng.next() - 0.5) * 6 * f, m.pulseY + (rng.next() - 0.5) * 6 * f); ctx.scale(1 + 0.45 * f, 1 + 0.45 * f); ctx.translate(-cols[i], -m.pulseY);
    }
    inkText(ctx, String(result.score[i]), cols[i], 0, scoreFx && scoreFx.idx === i ? playerTextColor(blobs[i].color) : '#fff');
    ctx.restore();
  }
  // 1/2 only help when both players look alike (#339); different colors read from the fill alone.
  const sameColor = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  if (rules.sets > 1) {
    drawSetDiamonds(ctx, setHistory(rules.sets, result.setScores), [result.blobs[0].color, result.blobs[1].color], view.s * k, headroom, sameColor(result.blobs[0].color, result.blobs[1].color));
  }
  // Names: fit into the column, first shrink the font, then wrap to two lines if needed
  const labels = hudLabels(names, s.levels, s.countries, rules, s.showLevel, s.replay);
  let labelH = m.lineH;
  const badges = rules.sets > 1 && sameColor(result.blobs[0].color, result.blobs[1].color);
  for (let i = 0; i < 2; i++) {
    ctx.fillStyle = playerTextColor(blobs[i].color);
    if (badges) drawParticipantBadge(ctx, i, cols[i] + (i === 0 ? -64 : 64), m.nameY);
    // A mark still decoding holds its whole label back, but keeps its room: no frame draws a name without its mark (#1460).
    const mark = labelMark(labels[i].mark), text = labels[i].text;
    const h = markHeld(labels[i].mark) ? fittedLabelHeight(ctx, text, m.nameMaxW, m.label, mark) : drawFittedLabel(ctx, text, cols[i], m.nameY, m.nameMaxW, m.label, mark);
    labelH = Math.max(labelH, h);
  }

  // Time left under a time limit (#1695) and the leader's handicap under catch-up (#1696), on one line below the names.
  let ruleH = 0;
  if (rules.timeLimit || rules.catchUp || rules.speedUp) {
    drawRuleLine(ctx, rules, result, reasonY(labelH, m), cols);
    ruleH = m.lineH;
  }

  if (reasonTimer > 0) {
    ctx.font = LABEL_FONT(16); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    const text = reason.toUpperCase(), y = reasonY(labelH, m) + ruleH, half = ctx.measureText(text).width / 2 + 10;
    withGroupAlpha(ctx, Math.min(1, reasonTimer / 20), { x: -half, y: y - 6, w: 2 * half, h: 34 }, c => {
      c.font = LABEL_FONT(16); c.textAlign = 'center'; c.textBaseline = 'top';
      inkText(c, text, 0, y, '#fff');
    });
  }
  ctx.restore();
  if (zoomFx) drawZoomText(ctx, s, zoomFx);
  // Stats & streak at match end, streak on the start screen
  if (result.phase === 'over') {
    const k = uiK(view), LH2 = Math.round(22 * k);
    // Portrait: lots of sand below the court → stats go there, not into the crowded horizon
    const statsY = view.y1 > GROUND + 260 ? GROUND + 70 : 345 + (k - 1) * 10;
    ctx.save(); ctx.translate(W / 2, statsY); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.font = `bold ${Math.round(15 * k)}px system-ui, sans-serif`; ctx.lineWidth = 4 * k; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.fillStyle = '#fff';
    const lines = [
      t('hud.stats.longest', { n: stats.longest }),
      t('hud.stats.smashFault', { a: stats.smashes[0], b: stats.smashes[1], c: stats.faults[0], d: stats.faults[1] }),
    ];
    if (rules.mode === 'bot') { const st = s.streak; if (st && (st.cur || st.best)) lines.push(t('hud.stats.streak', { cur: st.cur, best: st.best, level: rules.levelName })); }
    lines.forEach((l, i) => { ctx.strokeText(l, 0, i * LH2); ctx.fillText(l, 0, i * LH2); });
    ctx.restore();
  }
  if (msgTimer > 0) {
    const txt = message;
    ctx.font = LABEL_FONT(26);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    inkText(ctx, txt, W / 2, 188, '#fff');
  }
  // Paint last within the canvas HUD; DOM controls retain their own layer above it.
  const court = s.courtView;
  if (!court) { drawBallIndicator(ctx, s); return; }
  ctx.save(); setViewTransform(ctx, court); drawBallIndicator(ctx, { ...s, view: court }); ctx.restore();
}
/** `m:ss` left of the running set; null once the time is over. */
export function timeLeftText(limit: number, clock: number): string | null {
  const s = Math.ceil((limit - clock) / TICK_HZ);
  return s > 0 ? formatSeconds(s) : null;
}
/** The time stands in the middle, the handicap under the leader's name; a level score after the time says the next point wins. */
function drawRuleLine(ctx: CanvasRenderingContext2D, rules: HudRules, match: MatchState, y: number, cols: readonly number[]): void {
  ctx.font = LABEL_FONT(15); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  // Speed-up rally (#1697): how much faster than normal the ball flies in the running rally, from the second touch on; it joins the clock on the middle line.
  const boost = rules.speedUp && match.phase === 'play' ? Math.round((rallyFactor(match.stats.rally) - 1) * 100) : 0;
  const middle: string[] = [];
  if (rules.timeLimit) middle.push(timeLeftText(rules.timeLimit, match.clock) ?? (match.score[0] === match.score[1] ? t('hud.time.nextPoint') : formatSeconds(0)));
  if (boost) middle.push(t('hud.speedup', { n: boost }));
  if (middle.length) inkText(ctx, middle.join(' · '), 0, y, '#fff');
  if (!rules.catchUp) return;
  for (const i of [0, 1] as const) {
    const lost = Math.round((1 - catchUpFactor(match.score, i)) * 100);
    // Outside the clock's room: centred a little beyond the name column.
    if (lost) inkText(ctx, t('hud.catchup', { n: lost }), cols[i]! * 1.2, y, playerTextColor(match.blobs[i].color));
  }
}
/** Top-edge preview, also over the score (#2870): CSS minimums remain readable when the court is scaled down. */
function drawBallIndicator(ctx: CanvasRenderingContext2D, s: HudScene): void {
  const { match, view, rules } = s, k = W / TEAM_W, real = match.ball;
  // The wide court of a team match (#3000) is drawn smaller, about the ground (`drawFrame`).
  const ball = s.team ? { ...real, x: real.x * k, y: GROUND + (real.y - GROUND) * k } : real;
  if (match.phase !== 'play' || ball.y >= view.y0 - rules.ballR) return;
  // view.s is CSS pixels per world unit; drawFrame applies DPR separately to the canvas transform.
  const radius = Math.max(rules.ballR / 2, 14 / view.s);
  const extent = radius * Math.max(1, s.ballStyle.overlayExtent ?? 1);
  const height = Math.round((view.y0 - ball.y) / 10) / 10 + ' m';
  ctx.font = `bold ${Math.max(12, 11 / view.s)}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const half = Math.max(extent + 5, 22 / view.s, ctx.measureText(height).width / 2 + 2);
  const ax = Math.max(view.x0 + half + 2, Math.min(view.x1 - half - 2, ball.x));
  const tipX = Math.max(view.x0 + 2, Math.min(view.x1 - 2, ball.x));
  // The tip touches the view edge (or its safe-area inset, or the line of the performance overlay), including on phones.
  const tipY = view.y0 + Math.max(0, s.hudSafeTop ?? 0, s.hudLine ?? 0) / view.s;
  const caretHalf = half * 0.35, caretHeight = caretHalf * 18 / 13;
  // Join the caret at the circle boundary; omit the covered cap for one continuous outline.
  const joinY = tipY + caretHeight, cy = joinY + Math.sqrt(half * half - caretHalf * caretHalf);
  const bottom = cy + half, angle = -Math.acos(caretHalf / half);
  ctx.save(); ctx.beginPath(); ctx.rect(view.x0, tipY, view.x1 - view.x0, view.y1 - tipY); ctx.clip();
  ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.lineTo(ax + caretHalf, joinY);
  ctx.arc(ax, cy, half, angle, Math.PI - angle);
  ctx.closePath(); ctx.stroke(); ctx.fill();
  ctx.fillText(height, ax, bottom + 4);
  drawBall(ctx, { ...ball, x: ax, y: cy }, radius, null, s.ballStyle);
  ctx.restore();
}

/** Room around lettering for its outline and shadow (6 % and 10 % of the 64 px font, plus antialiasing). */
const INK_PAD = 20;

function drawZoomText(ctx: CanvasRenderingContext2D, s: HudScene, z: ZoomFx): void {
  const { view } = s;
  // 0-6: slaps from large to target size · 6-30: wobbles out (damped oscillation) · 30-84: holds · 84-102: disappears as a mirror of the entry.
  // A text with its own `end` (#2685) disappears in the 10 ticks before it, so that its short time stays readable.
  const t = z.t; let sx = 1, sy = 1, alpha = 1, rot = 0;
  if (t < 6) { const p = t / 6; const k = 1.9 - 0.9 * p; sx = k; sy = k; alpha = 0.5 + 0.5 * p; }
  else if (t < 30) {
    const p = t - 6, w = Math.exp(-p * 0.14) * Math.sin(p * 0.75);
    sx = 1 + w * 0.35; sy = 1 - w * 0.3; rot = w * 0.05;                 // Jelly wobble
  }
  const fade = z.end === undefined ? 18 : 10, fadeAt = (z.end ?? 102) - fade;
  if (t >= fadeAt && !z.hold) { const p = Math.min(1, (t - fadeAt) / fade); const k = 1 + 0.9 * p; sx = k; sy = k; alpha = 1 - p; }
  if (z.setAnnouncement) {
    ctx.save(); ctx.translate(W / 2, 250); ctx.rotate(rot); ctx.scale(sx, sy);
    drawSetAnnouncement(ctx, view, z, alpha, sx);
    ctx.restore(); return;
  }
  ctx.save();
  const k = 1 + (uiK(view) - 1) * 0.6, lines = z.text.split('\n');
  ctx.font = LABEL_FONT(64);
  const maxW = Math.max(...lines.map((l: string) => ctx.measureText(l).width)), avail = (view.x1 - view.x0) - 40;
  const fit = Math.min(k, avail / Math.max(1, maxW));   // never wider than the screen
  ctx.translate(W / 2, 250 - (k - 1) * 20); ctx.rotate(rot); ctx.scale(sx * fit, sy * fit);
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const LH = 62;
  const m = ctx.measureText(lines[0]), yOff = ((m.actualBoundingBoxAscent || 46) - (m.actualBoundingBoxDescent || 0)) / 2 - (lines.length - 1) * LH / 2; // optical centre
  // The lettering fades as one picture: its outline, shadow and fill layers must not show through each other (#2618).
  withGroupAlpha(ctx, alpha, { x: -maxW / 2 - INK_PAD, y: yOff - 80, w: maxW + 2 * INK_PAD, h: 80 + 30 + (lines.length - 1) * LH }, c => {
    c.font = LABEL_FONT(64); c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    lines.forEach((ln, i) => {
      const y = yOff + i * LH;
      inkText(c, ln, 0, y, z.name !== undefined && ln !== z.name ? '#fff' : playerTextColor(z.color));
    });
  }, { px: 64, zoom: sx });
  ctx.restore();
}
/** Fit the winner separately: even an unbroken name cannot shrink the result line. */
function drawSetAnnouncement(ctx: CanvasRenderingContext2D, view: View, z: ZoomFx, alpha: number, zoom: number): void {
  const name = z.setAnnouncement!.name, result = z.text.split('\n').at(-1)!;
  const avail = view.x1 - view.x0 - 64;
  const font = (size: number) => { ctx.font = LABEL_FONT(size); };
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
  ctx.scale(fit, fit);
  withGroupAlpha(ctx, alpha, { x: -avail / 2 - INK_PAD, y: -height / 2 - INK_PAD, w: avail + 2 * INK_PAD, h: height + 2 * INK_PAD }, c => {
    c.textAlign = 'center'; c.textBaseline = 'top';
    let y = -height / 2;
    c.font = LABEL_FONT(nameSize);
    for (const line of names) { inkText(c, line, 0, y, playerTextColor(z.color)); y += nameSize + 6; }
    c.font = LABEL_FONT(resultSize); inkText(c, result, 0, y + 6, '#fff');
  }, { px: Math.max(nameSize, resultSize), zoom });
}

/** The HUD over the court. Zoomed out (#1559), score, names and announcements keep the unzoomed fit; the court, its players and the ball preview stay in `view`. Expects the court transform on `ctx`. */
export function drawHudLayer(ctx: CanvasRenderingContext2D, scene: HudScene & { hudView?: View }): void {
  const { view } = scene, hud = scene.hudView;
  if (!hud || (hud.s === view.s && hud.ox === view.ox && hud.oy === view.oy)) { drawHUD(ctx, scene); return; }
  setViewTransform(ctx, hud); drawHUD(ctx, { ...scene, view: hud, courtView: view });
}
