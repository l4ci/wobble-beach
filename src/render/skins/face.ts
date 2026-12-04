import type { FaceKind } from '../../game/faces';
import type { EyeStyle, PartFrame } from './types';

/** Der bestehende Adapter hält den Ausdruckstyp für die Augenrenderer bereit. */
export type { FaceKind };

// Geometrie aus docs/design/2026-11-01-wobble-style-round2.html, Ursprung = Augenlinien-Anker (Mitte zwischen den Augen).
const EYE_X = 8, GAZE = 1.5;
/** Centre of the front eye before facing/rotation, including single and lowered eyes. */
export function frontEyeCenter(eyes?: EyeStyle): { x: number; y: number } {
  return { x: eyes?.single ? 0 : EYE_X, y: eyes?.id === 'sleepyeyes' ? 2 : 0 };
}
const ALMOND = '#241a14', MOUTH = '#5a2a0a', TEETH = '#fff8ee', TONGUE = '#ff8aa0';

type Ctx = CanvasRenderingContext2D;

/** Mund-Anker (Teile-Koordinaten) liegt im Gesichtskontext bei y = MOUTH_ANCHOR_Y. */
export const MOUTH_ANCHOR_Y = 12;

/**
 * Obere Mundkante des Ausdrucks in Teile-Koordinaten (Ursprung Mund-Anker) bei Abstand x von der Mundmitte.
 * Hauer hängen genau an dieser Linie; die Formen müssen zu mouth() unten passen.
 */
export function mouthTopY(kind: FaceKind, x: number, fangs = false): number {
  const bow = (end: number, mid: number, hw: number) => { const t = (x + hw) / (2 * hw), u = t * (1 - t); return end + 2 * u * (mid - end); };
  switch (kind) {
    case 'neutral': return bow(14, 19, 5) - MOUTH_ANCHOR_Y;
    case 'lost': return bow(18, 13, 5) - MOUTH_ANCHOR_Y;
    case 'jump': { const rx = fangs ? 6.5 : 3.2; return 16 - 4 * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2)) - MOUTH_ANCHOR_Y; }
    case 'smash': return 14 - MOUTH_ANCHOR_Y;
    case 'cheer': return 12 - MOUTH_ANCHOR_Y;
  }
}

function line(ctx: Ctx, color: string, w: number): void {
  ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
}

/** Zeichnet ein Auge; s = −1 links, +1 rechts; (gx, gy) = Blickversatz der Mandel. */
function eye(ctx: Ctx, kind: FaceKind, s: number, gx: number, gy: number, f: PartFrame): void {
  const { patch, line: ink } = f.palette;
  ctx.save(); ctx.translate(s * EYE_X, 0);
  if (kind !== 'cheer') { ctx.fillStyle = patch; ctx.beginPath(); ctx.ellipse(0, 0, 6.5, 5.5, 0, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = ALMOND;
  switch (kind) {
    case 'neutral':
      ctx.beginPath(); ctx.moveTo(-4 + gx, 1 + gy); ctx.quadraticCurveTo(gx, -5 + gy, 4 + gx, 1 + gy); ctx.quadraticCurveTo(gx, 5 + gy, -4 + gx, 1 + gy); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(1 + gx, -1 + gy, 1.3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-5, -4); ctx.quadraticCurveTo(0, -7, 5, -4); line(ctx, ink, 1.6);
      break;
    case 'jump':
      ctx.beginPath(); ctx.arc(gx, gy, 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(1.5 + gx, -2 + gy, 1.4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-6, -8); ctx.quadraticCurveTo(0, -11, 6, -8); line(ctx, ink, 1.6);
      break;
    case 'smash':
      ctx.beginPath(); ctx.moveTo(-5 + gx, gy); ctx.lineTo(5 + gx, gy); ctx.lineTo(5 + gx, 3 + gy); ctx.quadraticCurveTo(gx, 6 + gy, -5 + gx, 3 + gy); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(s * 6, -5); ctx.lineTo(-s * 6, -2); line(ctx, ink, 2);   // Braue: außen hoch, innen tief
      break;
    case 'lost':
      ctx.beginPath(); ctx.moveTo(-4 + gx, 2 + gy); ctx.quadraticCurveTo(gx, -3 + gy, 4 + gx, 2 + gy); ctx.quadraticCurveTo(gx, 5 + gy, -4 + gx, 2 + gy); ctx.fill();
      ctx.beginPath(); ctx.moveTo(s * 6, -4); ctx.quadraticCurveTo(0, -10, -s * 6, -7); line(ctx, ink, 1.6);   // innen hoch
      break;
    case 'cheer':
      ctx.beginPath(); ctx.moveTo(-5, 2); ctx.quadraticCurveTo(0, -5, 5, 2); line(ctx, ALMOND, 2.6);   // ^
      break;
  }
  ctx.restore();
}

/**
 * Mund-Teile (Anker mouth) ersetzen den passenden Teil des Ausdrucks-Munds, damit nichts doppelt
 * oder übereinander liegt: Zunge ersetzt die Zunge von cheer, Hauer ersetzen die Zähne von smash,
 * Teile aus CLOSED_MOUTH (Lutscher u. a.) halten den Mund geschlossen. Ohne Teil bleibt jeder
 * Ausdruck unverändert.
 */
const CLOSED_MOUTH: ReadonlySet<string> = new Set([
  'lollipop',
  'pipe',
  'snorkel',
]);

function mouth(ctx: Ctx, kind: FaceKind, ink: string, worn?: string): void {
  // The sparse piped smile replaces the mouth; open expression mouths would show through its icing.
  if (worn === 'icingsmile') return;
  if (worn !== undefined && CLOSED_MOUTH.has(worn) && kind !== 'lost') kind = 'neutral';
  switch (kind) {
    case 'neutral':
      ctx.beginPath(); ctx.moveTo(-5, 14); ctx.quadraticCurveTo(0, 19, 5, 14); line(ctx, ink, 2);
      break;
    case 'jump':
      ctx.fillStyle = MOUTH; ctx.beginPath(); ctx.ellipse(0, 16, worn === 'fangs' ? 6.5 : 3.2, 4, 0, 0, Math.PI * 2); ctx.fill();
      break;
    case 'smash':
      if (worn === 'fangs') { ctx.fillStyle = MOUTH; ctx.beginPath(); ctx.moveTo(-8, 14); ctx.lineTo(8, 14); ctx.lineTo(7, 19); ctx.lineTo(-7, 19); ctx.closePath(); ctx.fill(); line(ctx, ink, 1.6); break; }
      ctx.fillStyle = TEETH; ctx.beginPath(); ctx.moveTo(-8, 14); ctx.lineTo(8, 14); ctx.lineTo(7, 19); ctx.lineTo(-7, 19); ctx.closePath(); ctx.fill(); line(ctx, ink, 1.6);
      ctx.beginPath(); ctx.moveTo(-3, 14); ctx.lineTo(-3, 19); ctx.moveTo(3, 14); ctx.lineTo(3, 19); line(ctx, ink, 1);
      break;
    case 'lost':
      ctx.beginPath(); ctx.moveTo(-5, 18); ctx.quadraticCurveTo(0, 13, 5, 18); line(ctx, ink, 2);
      break;
    case 'cheer':
      ctx.fillStyle = MOUTH; ctx.beginPath(); ctx.moveTo(-7, 12); ctx.quadraticCurveTo(0, 24, 7, 12); ctx.closePath(); ctx.fill(); line(ctx, ink, 1.4);
      if (worn === 'tongue') break;
      ctx.fillStyle = TONGUE; ctx.beginPath(); ctx.moveTo(-5, 17); ctx.quadraticCurveTo(0, 22, 5, 17); ctx.fill();
      break;
  }
}

/**
 * Gesicht im unverformten Kontext am Augenlinien-Anker. Die Augen schauen in Bildschirmrichtung
 * f.gaze; die Kopfneigung f.rot wird dafür herausgerechnet. idx wird nicht gebraucht, weil das Set
 * symmetrisch ist und der Anker die Blickseite schon enthält. mouthPart ist die Teil-ID im Slot mouth.
 */
export function drawFace(ctx: Ctx, f: PartFrame, kind: FaceKind, _idx: number, eyes?: EyeStyle, mouthPart?: string): void {
  const a = f.gaze - f.rot, gx = Math.cos(a) * GAZE, gy = Math.sin(a) * GAZE;
  ctx.save();
  ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
  if (eyes) {
    for (const s of eyes.single ? [1] : [-1, 1]) {
      ctx.save(); ctx.translate(eyes.single ? 0 : s * EYE_X, 0);
      eyes.draw(ctx, kind, s, gx, gy, { ...f, tint: eyes.tint });
      ctx.restore();
    }
  } else for (const s of [-1, 1]) eye(ctx, kind, s, gx, gy, f);
  mouth(ctx, kind, f.palette.line, mouthPart);
  ctx.restore();
}
