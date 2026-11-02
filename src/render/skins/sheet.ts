import { PALETTES } from '../../data/colors';
import { ITEMS, type Item } from '../../data/items';
import { buildBodyPath } from './body';
import { drawFace } from './face';
import { fitViolations, SLOT_FRAMES, type Box } from './fit';
import { anchorFrames, blobGeometry } from './geometry';
import { HEAD_SHAPES } from './head-shapes';
import { partForItem, PARTS } from './registry';
import type { PartFrame } from './types';

/** Verformungszustände des Blobs (Eingaben von `blobGeometry`): Ruhe, Streckung, Stauchung, Neigung, Schrumpfen, Mischung. */
export const SHEET_STATES = [
  { label: 'ruhe', wob: 0, sway: 0, shrinkT: 0 },
  { label: 'gestreckt', wob: 0.3, sway: 0, shrinkT: 0 },
  { label: 'gestaucht', wob: -0.28, sway: 0, shrinkT: 0 },
  { label: 'neigung −', wob: 0, sway: -12, shrinkT: 0 },
  { label: 'neigung +', wob: 0, sway: 12, shrinkT: 0 },
  { label: 'schrumpf', wob: 0, sway: 0, shrinkT: 55 },
  { label: 'mix', wob: 0.3, sway: 12, shrinkT: 55 },
] as const;

const TILE = 128, WINDOW = 100, HEAD_Y = -72, WAIST_Y = -50, PAD = 8, HEAD_H = 18, LABEL_H = 16, S = 2;
const COLS = SHEET_STATES.length;

type Ctx = CanvasRenderingContext2D;
type Geom = ReturnType<typeof blobGeometry>;

function tile(ctx: Ctx, x: number, y: number, item: Item, shapeId: string, g: Geom, idx: 0 | 1): void {
  const palette = PALETTES.Orange, part = partForItem(item.id);
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, TILE, TILE); ctx.clip();
  ctx.fillStyle = '#f4efe4'; ctx.fillRect(x, y, TILE, TILE);
  const k = TILE / WINDOW;
  ctx.translate(x + TILE / 2, y + TILE / 2); ctx.scale(k, k); ctx.translate(0, -(item.slot === 'waist' ? WAIST_Y : HEAD_Y));
  ctx.save();
  ctx.scale(g.sx * g.shr, g.sy * g.shr);
  buildBodyPath(ctx, g, HEAD_SHAPES[shapeId]);
  ctx.fillStyle = palette.base; ctx.fill();
  ctx.strokeStyle = palette.line; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.restore();
  const frames = anchorFrames(g, 0, 0, idx, palette, 0);
  drawFace(ctx, frames['eye-line'], 'neutral', idx);
  if (part) part.draw(ctx, frames[part.anchor]);
  ctx.restore();
}

/** Gezeichnete Fläche eines Teils in Anker-Koordinaten (alpha > 0), ohne Verformung; `null` wenn nichts gezeichnet wird. */
export function measureDrawn(ctx: Ctx, item: Item, facing: 1 | -1): Box | null {
  const part = partForItem(item.id); if (!part) return null;
  const N = 400, C = N / 2, cv = ctx.canvas;
  cv.width = N; cv.height = N;
  ctx.clearRect(0, 0, N, N);
  const f: PartFrame = { x: C, y: C, scale: 1, rot: 0, palette: PALETTES.Orange, gaze: 0, facing };
  part.draw(ctx, f);
  const d = ctx.getImageData(0, 0, N, N).data;
  let x0 = N, y0 = N, x1 = -1, y1 = -1;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (d[(y * N + x) * 4 + 3] > 0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
  return x1 < 0 ? null : { x0: x0 - C, y0: y0 - C, x1: x1 - C, y1: y1 - C };
}

export interface FitIssue { item: string; facing: 1 | -1; box: Box | null; messages: string[] }
export interface SheetResult { canvas: HTMLCanvasElement; issues: FitIssue[]; box: Record<string, Box | null> }

/** Alle Items eines Teils (Basis zuerst, dann Varianten). */
export const itemsOfPart = (partId: string): Item[] => ITEMS.filter((i) => i.part === partId && i.slot !== 'headShape');

/** Kontaktbogen eines Teils (Verformung × Blickrichtung × Kopfform, danach alle Varianten) samt Passform-Prüfung. */
export function renderSheet(partId: string, doc: Document = document): SheetResult {
  if (!(partId in PARTS)) throw new Error(`Teil "${partId}" fehlt in PARTS (registry.ts)`);
  const items = itemsOfPart(partId);
  if (!items.length) throw new Error(`Teil "${partId}" hat kein Item in ITEMS (data/items.ts, partItems)`);
  const base = items[0];
  if (PARTS[partId].anchor !== base.slot) throw new Error(`Teil "${partId}": Anker "${PARTS[partId].anchor}" passt nicht zum Slot "${base.slot}" des Items`);

  const probe = doc.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const issues: FitIssue[] = [], box: Record<string, Box | null> = {};
  for (const facing of [1, -1] as const) {
    const b = measureDrawn(probe, base, facing);
    box[facing === 1 ? 'rechts' : 'links'] = b;
    const messages = fitViolations(b, SLOT_FRAMES[PARTS[partId].anchor]);
    if (messages.length) issues.push({ item: partId, facing, box: b, messages });
  }

  const shapeIds = Object.keys(HEAD_SHAPES);
  const rowsA = shapeIds.length * 2, rowsB = Math.ceil((items.length * 2) / COLS);
  const W = PAD + COLS * (TILE + PAD), rowH = TILE + LABEL_H + PAD;
  const H = HEAD_H + (rowsA + rowsB) * rowH + HEAD_H + PAD;
  const cv = doc.createElement('canvas'); cv.width = W * S; cv.height = H * S;
  const ctx = cv.getContext('2d')!;
  ctx.scale(S, S);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#222'; ctx.font = 'bold 12px sans-serif'; ctx.textBaseline = 'top';
  ctx.fillText(`${partId} · Slot ${base.slot} · ${items.length} Items`, PAD, 3);

  let y = HEAD_H;
  const label = (t: string, x: number, yy: number) => { ctx.fillStyle = '#555'; ctx.font = '10px sans-serif'; ctx.fillText(t, x, yy); };
  for (const shapeId of shapeIds) for (const idx of [0, 1] as const) {
    SHEET_STATES.forEach((s, c) => {
      const g = blobGeometry({ wob: s.wob, wobT: 0, sway: s.sway, shrinkT: s.shrinkT }, 0, 0);
      const x = PAD + c * (TILE + PAD);
      tile(ctx, x, y, base, shapeId, g, idx);
      label(`${shapeId} ${idx === 0 ? '▶' : '◀'} ${s.label}`, x, y + TILE + 2);
    });
    y += rowH;
  }
  ctx.fillStyle = '#222'; ctx.font = 'bold 12px sans-serif'; ctx.fillText('Varianten (Ruhe, Kopfform bumps; ▶ blickt rechts, ◀ blickt links)', PAD, y - 4 + 0); y += HEAD_H - 2;
  const g0 = blobGeometry({ wob: 0, wobT: 0, sway: 0, shrinkT: 0 }, 0, 0);
  items.forEach((it, n) => {
    for (const idx of [0, 1] as const) {
      const k = n * 2 + idx, x = PAD + (k % COLS) * (TILE + PAD), yy = y + Math.floor(k / COLS) * rowH;
      tile(ctx, x, yy, it, 'bumps', g0, idx);
      label(`${it.id} ${idx === 0 ? '▶' : '◀'}`, x, yy + TILE + 2);
    }
  });
  return { canvas: cv, issues, box };
}
