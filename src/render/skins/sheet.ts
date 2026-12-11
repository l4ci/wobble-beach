import { PALETTES, type ColorName } from '../../data/colors';
import { colorOfItem, ITEMS, type Item } from '../../data/items';
import { mkBlob } from '../../sim/blob';
import { drawBlob } from '../blob';
import { drawPartPass, type PartBody } from './part-pass';
import { buildBodyPath } from './body';
import { bodyTransformPoint } from './body-transform';
import { drawFace, type FaceKind } from './face';
import { fitViolations, mirrorMetric, mirrorFails, colorChangeMetric, colorChangeFails, overlapMetric, faceOverlapFails, SLOT_FRAMES, fitFrameFor, PART_FRAME_ISSUE, type Box } from './fit';
import { anchorFrames, blobGeometry } from './geometry';
import { HEAD_SHAPES } from './head-shapes';
import { eyesForItem, partForItem, PARTS, resolveSkin } from './registry';
import { EYE_STYLES } from './eyes';
import { patternOf } from '../patterns';
import { drawPatternInk } from '../patterns/draw';
import type { PatternSpec } from '../patterns/types';
import { SWING_FULL } from './swing-spring';
import type { Anchor, PartFrame } from './types';

/** Blob deformation states (inputs to `blobGeometry`): rest, stretch, squash, tilt, shrink, mix. */
export const SHEET_STATES = [
  { label: 'ruhe', wob: 0, sway: 0, shrinkT: 0 },
  { label: 'gestaucht', wob: 0.3, sway: 0, shrinkT: 0 },
  { label: 'gestreckt', wob: -0.28, sway: 0, shrinkT: 0 },
  { label: 'neigung −', wob: 0, sway: -12, shrinkT: 0 },
  { label: 'neigung +', wob: 0, sway: 12, shrinkT: 0 },
  { label: 'schrumpf', wob: 0, sway: 0, shrinkT: 55 },
  { label: 'mix', wob: 0.3, sway: 12, shrinkT: 55 },
] as const;

const TILE = 128, VIEW_PAD = 10, PAD = 8, HEAD_H = 18, LABEL_H = 16, S = 2;
const COLS = SHEET_STATES.length;
export const SHEET_EXPRESSIONS: readonly FaceKind[] = ['neutral', 'jump', 'smash', 'lost', 'cheer'];

type Ctx = CanvasRenderingContext2D;

export interface TileView { cx: number; cy: number; size: number }

/**
 * View window (world coordinates, square) of a tile: encloses the anchor's slot frame in all
 * deformation states and both facings, plus `VIEW_PAD`, so everything the frame allows is in the image.
 */
export function tileView(anchor: Anchor, fr: Box = SLOT_FRAMES[anchor]): TileView {
  const palette = PALETTES.Orange;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of SHEET_STATES) for (const idx of [0, 1] as const) {
    const f = anchorFrames(blobGeometry({ wob: s.wob, wobT: 0, sway: s.sway, shrinkT: s.shrinkT }, 0, 0), 0, 0, idx, palette, 0)[anchor];
    for (const [lx, ly] of [[fr.x0, fr.y0], [fr.x1, fr.y0], [fr.x0, fr.y1], [fr.x1, fr.y1]]) {
      // Keep face crops in the scalar frame. Other slots can use both transforms.
      const scalar = { ...f, bodyScale: undefined };
      const candidates = anchor === 'eye-line' ? [scalar] : [f, scalar];
      for (const frame of candidates) {
        const { x: wx, y: wy } = bodyTransformPoint(frame, lx, ly);
        x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); y0 = Math.min(y0, wy); y1 = Math.max(y1, wy);
      }
    }
  }
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) + 2 * VIEW_PAD };
}
type Geom = ReturnType<typeof blobGeometry>;

function tile(ctx: Ctx, x: number, y: number, item: Item | undefined, shapeId: string, g: Geom, idx: 0 | 1,
  kind: FaceKind = 'neutral', gaze = idx === 0 ? 0 : Math.PI, glasses = false, size = TILE, swing = false): void {
  const palette = PALETTES.Orange, part = item ? partForItem(item.id) : undefined;
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, size, size); ctx.clip();
  ctx.fillStyle = '#f4efe4'; ctx.fillRect(x, y, size, size);
  const v = !item || item.slot === 'headShape' ? { cx: 0, cy: -55, size: 140 } : tileView(item.slot === 'eyes' ? 'eye-line' : item.slot as Anchor, fitFrameFor(item.part, item.slot === 'eyes' ? 'eye-line' : item.slot as Anchor)), k = size / v.size;
  ctx.translate(x + size / 2, y + size / 2); ctx.scale(k, k); ctx.translate(-v.cx, -v.cy);
  const frames = anchorFrames(g, 0, 0, idx, palette, gaze, kind);
  // Full deflection while running forward: the loose piece trails to the back of either facing (#2302).
  if (part && swing) frames[part.anchor].swing = { a: frames[part.anchor].facing * SWING_FULL.a, b: frames[part.anchor].facing * SWING_FULL.b };
  const headShape = part?.headShape ?? HEAD_SHAPES[shapeId];
  const body = { g, shape: headShape, x: 0, y: 0 };
  if (part) drawPartPass(ctx, part, frames[part.anchor], 'behind', body);
  ctx.save();
  ctx.scale(g.sx * g.shr, g.sy * g.shr);
  buildBodyPath(ctx, g, headShape);
  ctx.fillStyle = palette.base; ctx.fill();
  ctx.strokeStyle = palette.line; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.restore();
  drawFace(ctx, frames['eye-line'], kind, idx, item ? eyesForItem(item.id) : undefined, part?.anchor === 'mouth' ? part.id : undefined);
  if (part) drawPartPass(ctx, part, frames[part.anchor], 'front', body);
  if (glasses) PARTS.sunglasses.draw(ctx, frames['eye-line']);
  ctx.restore();
}

/** Registered local raster: one world pixel per pixel, anchor exactly at (200,200).
 * Both facings share geometry; reflecting the context registers pixel edges exactly.
 */
function localRaster(ctx: Ctx, item: Item, facing: 1 | -1, kind: FaceKind, mirrored = false): Uint8ClampedArray {
  const N = 400, C = N / 2;
  ctx.canvas.width = N; ctx.canvas.height = N;
  ctx.save();
  if (mirrored) { ctx.translate(N, 0); ctx.scale(-1, 1); }
  const f: PartFrame = { x: C, y: C, scale: 1, rot: 0, palette: PALETTES.Orange,
    gaze: facing === 1 ? 0 : Math.PI, facing };
  drawProduct(ctx, item, f, kind);
  ctx.restore();
  return ctx.getImageData(0, 0, N, N).data;
}

/** Drawn area of a part in anchor coordinates (alpha > 0), same frame convention. */
export function measureDrawn(ctx: Ctx, item: Item, facing: 1 | -1, kind: FaceKind = 'neutral'): Box | null {
  const N = 400, C = N / 2, d = localRaster(ctx, item, facing, kind);
  let x0 = N, y0 = N, x1 = -1, y1 = -1;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (d[(y * N + x) * 4 + 3] > 0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
  return x1 < 0 ? null : { x0: x0 - C, y0: y0 - C, x1: x1 - C, y1: y1 - C };
}

export interface FitIssue { item: string; facing: 1 | -1; box: Box | null; messages: string[] }
export interface HeadShapeObservation { item: string; state: string; facing: 1 | -1; exposedPixels: number }
export interface SheetMetric { item: string; state: string; facing: 1 | -1; shape: string;
  value: number; numerator: number; denominator: number }
export interface SheetMetrics { mirror: SheetMetric | null; color: SheetMetric | null; faceRest: SheetMetric | null; faceExtreme: SheetMetric | null; bodyContact: SheetMetric | null }
export interface SheetTile { item: string; state: number; idx: 0 | 1; shape: string; label: string;
  /** Loose piece at full deflection (#2302); only parts with `swing` get these tiles. */
  swing?: boolean }
export interface SheetResult {
  canvas: HTMLCanvasElement; issues: FitIssue[]; box: Record<string, Box | null>;
  metrics?: SheetMetrics; tiles?: SheetTile[]; warnings?: string[];
  /** Head shapes use silhouette comparisons, never a SkinPart anchor frame. */
  combinations?: string[]; observations?: HeadShapeObservation[];
  /** Pattern skins: worst face-window ink (px), worst mirror mismatch (fraction), least visible tile (px). */
  patternMetrics?: { faceInk: number; mirror: number; visible: number };
}

/** All items of a part (base first, then variants). */
export const itemsOfPart = (partId: string): Item[] => ITEMS.filter((i) => i.part === partId && i.slot !== 'headShape');

/** Compact plan: no repeated base tiles; extra forms and variants use the resting pose. */
export function sheetTiles(items: Item[], shapes = Object.keys(HEAD_SHAPES)): SheetTile[] {
  const base = items[0].id, fixedShape = partForItem(base)?.headShape?.id;
  const baseShape = fixedShape ?? 'bumps';
  if (fixedShape) shapes = [fixedShape];
  return [
    ...SHEET_STATES.map((s, state): SheetTile => ({ item: base, state, idx: 0, shape: baseShape, label: s.label })),
    { item: base, state: 0, idx: 1, shape: baseShape, label: 'opposite' },
    ...shapes.filter(shape => shape !== baseShape).map((shape): SheetTile => ({ item: base, state: 0, idx: 0, shape, label: shape })),
    ...items.slice(1).map((it): SheetTile => ({ item: it.id, state: 0, idx: 0, shape: baseShape, label: it.id })),
    ...(partForItem(base)?.swing ? ([0, 1] as const).map((idx): SheetTile => ({ item: base, state: 0, idx, shape: baseShape, label: `swing ${idx === 0 ? '▶' : '◀'}`, swing: true })) : []),
  ];
}

function measureSheet(items: Item[], anchor: Anchor, isEyes: boolean, doc: Document) {
  const probe = doc.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const issues: FitIssue[] = [], box: Record<string, Box | null> = {}, metrics: SheetMetrics = { mirror: null, color: null, faceRest: null, faceExtreme: null, bodyContact: null };
  for (const it of items) {
    const kinds = isEyes ? SHEET_EXPRESSIONS : ['neutral'] as const;
    for (const facing of [1, -1] as const) {
      const bounds = kinds.map(kind => measureDrawn(probe, it, facing, kind));
      const drawn = bounds.filter((b): b is Box => b !== null);
      const b = drawn.length ? { x0: Math.min(...drawn.map(b => b.x0)), y0: Math.min(...drawn.map(b => b.y0)),
        x1: Math.max(...drawn.map(b => b.x1)), y1: Math.max(...drawn.map(b => b.y1)) } : null;
      if (it === items[0]) box[facing === 1 ? 'rechts' : 'links'] = b;
      const messages = fitViolations(b, fitFrameFor(it.part, anchor), 1, it.part);
      if (messages.length) issues.push({ item: it.id, facing, box: b, messages });
    }
    for (const kind of kinds) {
      try {
        const m = mirrorMetric(localRaster(probe, it, 1, kind), localRaster(probe, it, -1, kind, true));
        const metric: SheetMetric = { item: it.id, state: `ruhe/${kind}`, shape: 'all', facing: -1,
          value: m.fraction, numerator: m.xorPixels, denominator: m.unionPixels };
        if (!metrics.mirror || metric.value > metrics.mirror.value) metrics.mirror = metric;
        if (mirrorFails(m.fraction)) issues.push({ item: it.id, facing: -1, box: null,
          messages: [`Mirror deviation ${percent(m.fraction)} (${m.xorPixels}/${m.unionPixels} px, ${kind}); error from 3 %`] });
      } catch (e) {
        issues.push({ item: it.id, facing: -1, box: null, messages: [`Mirror: ${String(e)}`] });
      }
    }
  }
  measureColorAndOverlap(items, isEyes, probe, issues, metrics, doc);
  const warnings = [
    ...(metrics.faceExtreme ? [`Extreme face: ${metricText(metrics.faceExtreme)}; warning only`] : []),
    ...(metrics.bodyContact ? [`Body contact minimum: ${metricText(metrics.bodyContact)}; warning only, no minimum value`] : []),
  ];
  return { issues, box, metrics, warnings };
}

/** Fixed world raster, matching the actual fill contour and product frames (no outline-as-body approximation). */
function worldRaster(ctx: Ctx, draw: (ctx: Ctx) => void): Uint8ClampedArray {
  ctx.canvas.width = 300; ctx.canvas.height = 300;
  draw(ctx);
  return ctx.getImageData(0, 0, 300, 300).data;
}

function drawProduct(ctx: Ctx, item: Item, f: PartFrame, kind: FaceKind = 'neutral', body?: PartBody, pass: 'all' | 'front' = 'all'): void {
  const part = partForItem(item.id), eyes = eyesForItem(item.id);
  if (part) {
    if (pass === 'all') drawPartPass(ctx, part, f, 'behind', body);
    drawPartPass(ctx, part, f, 'front', body);
    return;
  }
  if (!eyes) return;
  const a = f.gaze - f.rot;
  ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
  for (const side of [-1, 1]) {
    ctx.save(); ctx.translate(side * 8, 0);
    eyes.draw(ctx, kind, side, Math.cos(a) * 1.5, Math.sin(a) * 1.5, { ...f, tint: eyes.tint });
    ctx.restore();
  }
  ctx.restore();
}

function measureColorAndOverlap(items: Item[], isEyes: boolean, probe: Ctx, issues: FitIssue[], metrics: SheetMetrics, doc: Document): void {
  for (const variant of items.slice(1)) for (const facing of [1, -1] as const) {
    try {
      const m = colorChangeMetric(localRaster(probe, items[0], facing, 'neutral'), localRaster(probe, variant, facing, 'neutral'));
      const metric: SheetMetric = { item: variant.id, state: 'ruhe/neutral', shape: 'all', facing,
        value: m.fraction, numerator: m.changedPixels, denominator: m.basePixels };
      if (!metrics.color || metric.value < metrics.color.value) metrics.color = metric;
      if (colorChangeFails(metric.value)) issues.push({ item: variant.id, facing, box: null,
        messages: [`Colour change ${percent(metric.value)} (${m.changedPixels}/${m.basePixels} px); error up to 30 %`] });
    } catch (e) { issues.push({ item: variant.id, facing, box: null, messages: [`Colour: ${String(e)}`] }); }
  }
  const exemptFace = isEyes || items[0].slot === 'eye-line' || items[0].slot === 'mouth';
  const ctx = doc.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  // Cache geometry masks across all variants. The drawing itself still runs for every item.
  const fixedShape = partForItem(items[0].id)?.headShape?.id;
  const shapes = fixedShape ? [fixedShape] : Object.keys(HEAD_SHAPES);
  for (const [stateIndex, state] of SHEET_STATES.entries()) for (const shape of shapes) for (const idx of [0, 1] as const) {
    const g = blobGeometry({ ...state, wobT: 0 }, 0, 0), gaze = idx === 0 ? 0 : Math.PI;
    const frames = anchorFrames(g, 150, 260, idx, PALETTES.Orange, gaze);
    const scene: PartBody = { g, shape: HEAD_SHAPES[shape], x: 150, y: 260 };
    const body = worldRaster(ctx, c => {
      c.translate(150, 260); c.scale(g.sx * g.shr, g.sy * g.shr);
      buildBodyPath(c, g, HEAD_SHAPES[shape]); c.fillStyle = '#000'; c.fill();
    });
    const face = exemptFace ? null : worldRaster(ctx, c => drawFace(c, frames['eye-line'], 'neutral', idx));
    for (const it of items) {
      const part = partForItem(it.id), anchor = part?.anchor ?? 'eye-line';
      const raster = worldRaster(ctx, c => drawProduct(c, it, frames[anchor], 'neutral', scene));
      const context = { item: it.id, state: state.label, shape, facing: frames[anchor].facing };
      try {
        // Body intersection / part area: swapping the reducer arguments sets the correct denominator.
        const m = overlapMetric(body, raster), metric: SheetMetric = { ...context,
          value: m.fraction, numerator: m.intersectionPixels, denominator: m.referencePixels };
        if (!metrics.bodyContact || metric.value < metrics.bodyContact.value) metrics.bodyContact = metric;
        if (face) {
          // Rear cloth is below the body and face and cannot occlude the face.
          // Bounds/mirror/color still measure both passes; only foreground ink can cover it.
          const foreground = part?.drawBehind
            ? worldRaster(ctx, c => drawProduct(c, it, frames[anchor], 'neutral', scene, 'front')) : raster;
          const m = overlapMetric(foreground, face), metric: SheetMetric = { ...context,
            value: m.fraction, numerator: m.intersectionPixels, denominator: m.referencePixels };
          const key = stateIndex === 0 ? 'faceRest' : 'faceExtreme';
          if (!metrics[key] || metric.value > metrics[key].value) metrics[key] = metric;
        }
      } catch (e) { issues.push({ item: it.id, facing: context.facing, box: null, messages: [`Raster ${state.label}/${shape}: ${String(e)}`] }); }
    }
  }
  if (metrics.faceRest && faceOverlapFails(metrics.faceRest.value)) {
    const m = metrics.faceRest;
    issues.push({ item: m.item, facing: m.facing, box: null,
      messages: [`Resting face ${metricText(m)} (${m.numerator}/${m.denominator} px); error above 2 %`] });
  }
}

const percent = (v: number) => `${(v * 100).toFixed(2)} %`;
const metricText = (m: SheetMetric) => `${percent(m.value)} · ${m.item} · ${m.state} · ${m.shape} · ${m.facing === 1 ? 'right' : 'left'}`;

function reportLines(report: Pick<SheetResult, 'issues' | 'box' | 'metrics' | 'warnings'>): string[] {
  const bounds = (b: Box | null | undefined) => b ? `x ${b.x0}…${b.x1}, y ${b.y0}…${b.y1}` : 'empty';
  return [
    `Frame: ${report.issues.some(i => i.messages.some(m => /slot frame|empty area/.test(m))) ? 'ERROR' : 'ok'} · alpha > 0 · tolerance 1 px`,
    `Frame px: right ${bounds(report.box.rechts)}; left ${bounds(report.box.links)}`,
    `Mirror: ${report.metrics?.mirror ? metricText(report.metrics.mirror) : 'empty mask'} · error from 3 %`,
    `Colour change minimum: ${report.metrics?.color ? metricText(report.metrics.color) : 'not applicable'} · error up to 30 %`,
    `Resting face maximum: ${report.metrics?.faceRest ? metricText(report.metrics.faceRest) : 'exempt (face product)'} · error above 2 %`,
    ...(report.warnings ?? []).map(w => `WARNING ${w}`),
    'Grid: 1 world px/px · alpha > 40 · RGB distance sum > 30',
    ...report.issues.flatMap(i => i.messages.map(m => `ERROR ${i.item}: ${m}`)),
  ];
}

function renderPartStrip(partId: string, items: Item[], report: Pick<SheetResult, 'issues' | 'box' | 'metrics' | 'warnings'>, doc: Document): SheetResult {
  const tiles = sheetTiles(items), size = 96, cols = Math.min(7, tiles.length), rowH = size + LABEL_H + PAD;
  const W = PAD + cols * (size + PAD), metricY = HEAD_H + Math.ceil(tiles.length / cols) * rowH;
  const lines = reportLines(report);
  const anchor = PARTS[partId].anchor, frame = fitFrameFor(partId, anchor);
  if (frame !== SLOT_FRAMES[anchor]) lines.splice(1, 0, `Part envelope (${PART_FRAME_ISSUE[partId] ?? '?'}): x ${frame.x0}…${frame.x1}, y ${frame.y0}…${frame.y1}`);
  const H = metricY + lines.length * LABEL_H + PAD, canvas = doc.createElement('canvas');
  canvas.width = W * S; canvas.height = H * S;
  const ctx = canvas.getContext('2d')!; ctx.scale(S, S);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.textBaseline = 'top';
  ctx.fillStyle = '#222'; ctx.font = 'bold 12px sans-serif';
  ctx.fillText(`${partId} · slot ${items[0].slot} · ${items.length} items`, PAD, 3);
  for (const [n, t] of tiles.entries()) {
    const x = PAD + n % cols * (size + PAD), y = HEAD_H + Math.floor(n / cols) * rowH;
    const state = SHEET_STATES[t.state], g = blobGeometry({ ...state, wobT: 0 }, 0, 0);
    tile(ctx, x, y, ITEMS.find(it => it.id === t.item), t.shape, g, t.idx, 'neutral', t.idx === 0 ? 0 : Math.PI, false, size, t.swing);
    ctx.fillStyle = '#555'; ctx.font = '10px sans-serif'; ctx.fillText(t.label, x, y + size + 2, size);
  }
  ctx.font = '10px sans-serif';
  for (const [n, line] of lines.entries()) {
    ctx.fillStyle = line.startsWith('ERROR') ? '#a12a1e' : line.startsWith('WARNING') ? '#8a5300' : '#333';
    ctx.fillText(line, PAD, metricY + n * LABEL_H, W - 2 * PAD);
  }
  return { canvas, ...report, tiles };
}

/** Contact sheet of a part (deformation × facing × head shape, then all variants) with fit check. */
export function renderSheet(partId: string, doc: Document = document): SheetResult {
  const color = colorOfItem(partId);
  if (color) return renderColorSheet(partId, color, doc);
  if (partId in HEAD_SHAPES) return renderHeadShapeSheet(partId, doc);
  const isEyes = partId in EYE_STYLES;
  if (!(partId in PARTS) && !isEyes) throw new Error(`Part "${partId}" is missing from PARTS/EYE_STYLES (registry.ts)`);
  const items = itemsOfPart(partId);
  if (!items.length) throw new Error(`Part "${partId}" has no item in ITEMS (data/items.ts, partItems)`);
  const base = items[0];
  const anchor = isEyes ? 'eye-line' : PARTS[partId].anchor;
  if (isEyes ? base.slot !== 'eyes' : anchor !== base.slot) throw new Error(`Part "${partId}": anchor "${anchor}" does not match the item's slot "${base.slot}"`);

  const { issues, box, metrics, warnings } = measureSheet(items, anchor, isEyes, doc);
  if (!isEyes) return renderPartStrip(partId, items, { issues, box, metrics, warnings }, doc);

  const shapeIds = Object.keys(HEAD_SHAPES);
  const rowsA = shapeIds.length * 2, rowsB = isEyes ? items.length * 2 + 2 : Math.ceil((items.length * 2) / COLS);
  const W = PAD + COLS * (TILE + PAD), rowH = TILE + LABEL_H + PAD;
  const H = HEAD_H + (rowsA + rowsB) * rowH + HEAD_H + PAD + reportLines({ issues, box, metrics, warnings }).length * LABEL_H;
  const cv = doc.createElement('canvas'); cv.width = W * S; cv.height = H * S;
  const ctx = cv.getContext('2d')!;
  ctx.scale(S, S);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#222'; ctx.font = 'bold 12px sans-serif'; ctx.textBaseline = 'top';
  ctx.fillText(`${partId} · slot ${base.slot} · ${items.length} items`, PAD, 3);

  let y = HEAD_H;
  const label = (t: string, x: number, yy: number) => { ctx.fillStyle = '#555'; ctx.font = '10px sans-serif'; ctx.fillText(t, x, yy); };
  for (const shapeId of shapeIds) for (const idx of [0, 1] as const) {
    SHEET_STATES.forEach((s, c) => {
      const g = blobGeometry({ wob: s.wob, wobT: 0, sway: s.sway, shrinkT: s.shrinkT }, 0, 0);
      const x = PAD + c * (TILE + PAD);
      tile(ctx, x, y, base, shapeId, g, idx, 'neutral', isEyes && idx === 1 ? Math.PI : 0);
      label(`${shapeId} ${idx === 0 ? '▶' : '◀'} ${s.label}`, x, y + TILE + 2);
    });
    y += rowH;
  }
  ctx.fillStyle = '#222'; ctx.font = 'bold 12px sans-serif';
  ctx.fillText(isEyes ? 'Variants × 5 expressions; sunglasses; gaze targets' : 'Variants (rest, head shape bumps; ▶ faces right, ◀ faces left)', PAD, y - 4);
  y += HEAD_H - 2;
  const g0 = blobGeometry({ wob: 0, wobT: 0, sway: 0, shrinkT: 0 }, 0, 0);
  if (isEyes) {
    for (const it of items) for (const idx of [0, 1] as const) {
      SHEET_EXPRESSIONS.forEach((kind, c) => {
        const x = PAD + c * (TILE + PAD);
        tile(ctx, x, y, it, 'bumps', g0, idx, kind, idx === 0 ? 0 : Math.PI);
        label(`${it.id} ${idx === 0 ? '▶' : '◀'} ${kind}`, x, y + TILE + 2);
      });
      const x = PAD + 5 * (TILE + PAD);
      tile(ctx, x, y, it, 'bumps', g0, idx, 'neutral', idx === 0 ? 0 : Math.PI, true);
      label(`${it.id} + sunglasses`, x, y + TILE + 2);
      y += rowH;
    }
    for (const idx of [0, 1] as const) {
      [0, Math.PI / 2, Math.PI, -Math.PI / 2].forEach((gaze, c) => {
        const x = PAD + c * (TILE + PAD);
        tile(ctx, x, y, base, 'bumps', g0, idx, 'neutral', gaze);
        label(`${idx === 0 ? '▶' : '◀'} gaze ${['right', 'down', 'left', 'up'][c]}`, x, y + TILE + 2);
      });
      y += rowH;
    }
    ctx.font = '10px sans-serif';
    const lines = reportLines({ issues, box, metrics, warnings });
    lines.forEach((line, n) => { ctx.fillStyle = line.startsWith('WARNING') ? '#8a5300' : '#333'; ctx.fillText(line, PAD, y + n * LABEL_H, W - 2 * PAD); });
    return { canvas: cv, issues, box, metrics, warnings };
  }
  return { canvas: cv, issues, box, metrics, warnings };
}

/** Pattern ink alone (no base, no face) on the body silhouette, at the colour sheet's raster position. */
function patternRaster(ctx: Ctx, spec: PatternSpec, state: typeof SHEET_STATES[number], shape: string, idx: 0 | 1, faceOnly: boolean, mirrored = false): Uint8ClampedArray {
  return worldRaster(ctx, c => {
    const g = blobGeometry({ ...state, wobT: 0 }, 0, 0);
    c.save();
    if (mirrored) { c.translate(300, 0); c.scale(-1, 1); }
    c.translate(150, 260); c.scale(g.sx * g.shr, g.sy * g.shr);
    buildBodyPath(c, g, HEAD_SHAPES[shape]!); c.clip();
    drawPatternInk(c, spec, g, idx === 0 ? 1 : -1, faceOnly);
    c.restore();
  });
}

/** Ink pixels of `a` and `b` that differ in presence or colour, over their union (pattern mirror check). */
function colorMirrorFraction(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let union = 0, diff = 0;
  for (let p = 0; p < a.length; p += 4) {
    const ia = a[p + 3]! > 128, ib = b[p + 3]! > 128;
    if (!ia && !ib) continue;
    union++;
    if (ia !== ib || Math.max(...[0, 1, 2].map(k => Math.abs(a[p + k]! - b[p + k]!))) > 48) diff++;
  }
  return union ? diff / union : 0;
}

/** Most pattern pixels allowed in the face window (antialiased shape edges only). */
const FACE_INK_LIMIT = 12;
/** Fewest pixels by which a pattern body must differ from its Purist base. */
const PATTERN_VISIBLE_MIN = 100;

/** Body colours use the actual game renderer, without inventing a SkinPart slot.
 * Compare alpha against the same plain body to detect escaped material ink;
 * measure every deformation, head and facing on an unclipped full-figure raster.
 * Patterns add three checks: face window free of pattern ink, side 1 the mirror of side 0, pattern visible.
 */
function renderColorSheet(id: string, color: ColorName, doc: Document): SheetResult {
  const shapes = Object.keys(HEAD_SHAPES), size = 96, rowH = size + LABEL_H + PAD;
  const W = PAD + COLS * (size + PAD), rows = shapes.length * 2;
  const spec = patternOf(PALETTES[color]);
  const metricY = HEAD_H + rows * rowH, H = metricY + (spec ? 6 : 3) * LABEL_H + PAD;
  const canvas = doc.createElement('canvas'); canvas.width = W * S; canvas.height = H * S;
  const ctx = canvas.getContext('2d')!; ctx.scale(S, S);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#222'; ctx.font = 'bold 12px sans-serif'; ctx.textBaseline = 'top';
  ctx.fillText(`${id} · body colour · all head shapes and deformations`, PAD, 3);
  const probe = doc.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  // Pattern checks raster on their own canvas: `probe` still holds the tile image until it is copied
  const inkProbe = doc.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const issues: FitIssue[] = [], box: Record<string, Box | null> = {}, tiles: SheetTile[] = [];
  const draw = (c: Ctx, state: typeof SHEET_STATES[number], shape: string, idx: 0 | 1, effects: boolean) => {
    const palette = PALETTES[color], blob = mkBlob(150, palette.base, palette.shade, '');
    blob.y = 260; Object.assign(blob.cos, state, { wobT: 0 });
    drawBlob(c, blob, idx, {
      palette, colorEffects: effects, skin: resolveSkin({ id: shape, parts: [] }), face: 'neutral',
      shadow: null, frame: 0, phase: 'menu', look: { x: 150 + (idx === 0 ? 100 : -100), y: 190 },
      ball: { x: 0, y: 0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false },
    });
  };
  let row = 0, worstFace = 0, worstMirror = 0, worstVisible = Infinity;
  for (const shape of shapes) for (const idx of [0, 1] as const) {
    for (const [stateIndex, state] of SHEET_STATES.entries()) {
      const plain = worldRaster(probe, c => draw(c, state, shape, idx, false));
      const painted = worldRaster(probe, c => draw(c, state, shape, idx, true));
      let x0 = 300, y0 = 300, x1 = -1, y1 = -1, escaped = 0;
      for (let y = 0; y < 300; y++) for (let x = 0; x < 300; x++) {
        const p = (y * 300 + x) * 4;
        if (painted[p + 3]) {
          x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
          if (!plain[p + 3]) escaped++;
        }
      }
      const bounds = x1 < 0 ? null : { x0: x0 - 150, y0: y0 - 260, x1: x1 - 150, y1: y1 - 260 };
      const facing = idx === 0 ? 1 : -1;
      const messages: string[] = [];
      if (!bounds) messages.push('empty area');
      if (x0 <= 0 || y0 <= 0 || x1 >= 300 || y1 >= 300) messages.push('Body touches the grid edge');
      if (escaped) messages.push(`${escaped} material pixels outside the body outline`);
      if (spec) {
        let visible = 0;
        for (let p = 0; p < painted.length; p += 4) if (Math.max(...[0, 1, 2].map(k => Math.abs(painted[p + k]! - plain[p + k]!))) > 16) visible++;
        if (visible < PATTERN_VISIBLE_MIN) messages.push(`Pattern barely visible (${visible} px)`);
        worstVisible = Math.min(worstVisible, visible);
        if (spec.layers.length) {
          const face = patternRaster(inkProbe, spec, state, shape, idx, true);
          let ink = 0;
          for (let p = 3; p < face.length; p += 4) if (face[p]! > 64) ink++;
          worstFace = Math.max(worstFace, ink);
          if (ink > FACE_INK_LIMIT) messages.push(`${ink} pattern pixels in the face window`);
          if (idx === 1 && state.sway === 0) {
            const fraction = colorMirrorFraction(patternRaster(inkProbe, spec, state, shape, 0, false), patternRaster(inkProbe, spec, state, shape, 1, false, true));
            worstMirror = Math.max(worstMirror, fraction);
            if (mirrorFails(fraction)) messages.push(`Pattern not mirrored (${(fraction * 100).toFixed(1)} %)`);
          }
        }
      }
      if (messages.length) issues.push({ item: id, facing, box: bounds, messages: [`${shape}/${state.label}: ${messages.join('; ')}`] });
      if (stateIndex === 0 && shape === 'bumps') box[idx === 0 ? 'rechts' : 'links'] = bounds;
      const x = PAD + stateIndex * (size + PAD), y = HEAD_H + row * rowH;
      // The same canonical raster is used for the tile and its clipping check.
      ctx.fillStyle = '#f4efe4'; ctx.fillRect(x, y, size, size);
      ctx.drawImage(probe.canvas, 80, 130, 140, 140, x, y, size, size);
      const label = `${shape} ${idx === 0 ? '▶' : '◀'} ${state.label}`;
      ctx.fillStyle = '#555'; ctx.font = '10px sans-serif'; ctx.fillText(label, x, y + size + 2, size);
      tiles.push({ item: id, state: stateIndex, idx, shape, label });
    }
    row++;
  }
  ctx.fillStyle = issues.length ? '#a12a1e' : '#333'; ctx.font = '10px sans-serif';
  ctx.fillText(`${tiles.length} body grids · alpha > 0 · no edge contact`, PAD, metricY);
  ctx.fillText('Material clipping: compared with the same body without colour effects', PAD, metricY + LABEL_H);
  ctx.fillText(issues.length ? `${issues.length} errors; details in the terminal` : 'Check: ok · material stays inside the body outline', PAD, metricY + 2 * LABEL_H);
  if (spec) {
    ctx.fillText(`Face window: max ${worstFace} pattern pixels (limit ${FACE_INK_LIMIT})`, PAD, metricY + 3 * LABEL_H);
    ctx.fillText(`Mirroring side 1 vs side 0: max ${(worstMirror * 100).toFixed(1)} % (limit 3 %)`, PAD, metricY + 4 * LABEL_H);
    ctx.fillText(`Visibility vs Purist: min ${worstVisible} px (limit ${PATTERN_VISIBLE_MIN})`, PAD, metricY + 5 * LABEL_H);
  }
  return { canvas, issues, box, tiles, ...(spec ? { patternMetrics: { faceInk: worstFace, mirror: +worstMirror.toFixed(4), visible: worstVisible } } : {}) };
}

/** Head contour alone, then every hat/hair base in every state and facing.
 * Pixel differences against plain expose any crown still visible after the overlay.
 * An open band or sparse hair may intentionally leave the crown visible; the sheet
 * reports that evidence without treating it as a Part anchor violation.
 */
function renderHeadShapeSheet(shapeId: string, doc: Document): SheetResult {
  const combinations = ITEMS.filter(i => (i.slot === 'head-top' || i.slot === 'hair') && !i.tint);
  const W = PAD + COLS * (TILE + PAD), rowH = TILE + LABEL_H + PAD;
  const H = HEAD_H + (combinations.length + 1) * 2 * rowH + PAD;
  const canvas = doc.createElement('canvas'); canvas.width = W * S; canvas.height = H * S;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(S, S); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#222'; ctx.font = 'bold 12px sans-serif'; ctx.textBaseline = 'top';
  ctx.fillText(`${shapeId} · head shape · all hats/hair · Δ = visible outline pixels vs plain`, PAD, 3);
  const probes = [doc.createElement('canvas'), doc.createElement('canvas')];
  probes.forEach(cv => { cv.width = TILE * S; cv.height = TILE * S; });
  const observations: HeadShapeObservation[] = [];
  let y = HEAD_H;
  for (const item of [undefined, ...combinations]) for (const idx of [0, 1] as const) {
    SHEET_STATES.forEach((state, col) => {
      const g = blobGeometry({ ...state, wobT: 0 }, 0, 0), x = PAD + col * (TILE + PAD);
      const images = probes.map((cv, n) => {
        const c = cv.getContext('2d', { willReadFrequently: true })!;
        c.setTransform(S, 0, 0, S, 0, 0);
        tile(c, 0, 0, item, n === 0 ? 'plain' : shapeId, g, idx);
        return c.getImageData(0, 0, cv.width, cv.height).data;
      });
      let exposedPixels = 0;
      for (let p = 0; p < images[0].length; p += 4) {
        if (Math.max(...[0, 1, 2].map(c => Math.abs(images[0][p + c] - images[1][p + c]))) > 16) exposedPixels++;
      }
      observations.push({ item: item?.id ?? '(frei)', state: state.label, facing: idx === 0 ? 1 : -1, exposedPixels });
      tile(ctx, x, y, item, shapeId, g, idx);
      ctx.fillStyle = '#555'; ctx.font = '10px sans-serif';
      ctx.fillText(`${item?.id ?? 'none'} ${idx === 0 ? '▶' : '◀'} ${state.label} Δ${exposedPixels}`, x, y + TILE + 2);
    });
    y += rowH;
  }
  // Mark the largest visible difference across both facings, not merely the resting pose.
  for (const [n, item] of [undefined, ...combinations].entries()) {
    const worst = observations.filter(o => o.item === (item?.id ?? '(frei)')).reduce((a, b) => b.exposedPixels > a.exposedPixels ? b : a);
    const col = SHEET_STATES.findIndex(s => s.label === worst.state), row = n * 2 + (worst.facing === 1 ? 0 : 1);
    const x = PAD + col * (TILE + PAD) + 3, yy = HEAD_H + row * rowH + 3;
    ctx.fillStyle = '#ffe781'; ctx.fillRect(x, yy, 65, 14);
    ctx.fillStyle = '#222'; ctx.font = 'bold 10px sans-serif';
    ctx.fillText(`MAX Δ${worst.exposedPixels}`, x + 3, yy + 2);
  }
  return { canvas, issues: [], box: {}, combinations: combinations.map(i => i.id), observations };
}
