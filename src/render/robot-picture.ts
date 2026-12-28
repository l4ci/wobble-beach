import { robot } from './beach';
import { RESULT_FIGURE } from './skins/item-image';

/** Lamp colour per bot level: easy, medium, hard. */
const LAMPS = ['#4be08a', '#ffd84a', '#ff5a4d'] as const;

/** A bot of this level, as large and on the same ground line as a wobble of `drawResultWobble`; `side` 0 looks right. */
export function drawRobotPicture(canvas: HTMLCanvasElement, level: number, side: 0 | 1, height: number): void {
  const k = height / RESULT_FIGURE.height;
  canvas.width = Math.round(RESULT_FIGURE.width * k); canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(k, k);
  robot(ctx, { x: RESULT_FIGURE.width / 2, foot: RESULT_FIGURE.feet, size: 1, side, lamp: LAMPS[level] ?? LAMPS[1] });
}
