import { INK, trophy, type Ctx } from './beach';

/**
 * The props of the empty states (#3253, `ui/components/empty-state.ts`), in the frame `scene`: right of the middle, where the
 * wobble stands left of it. `FOOT` is the ground line both stand on, `X` the middle of the prop.
 */
const FOOT = 152, X = 52;

function shadow(c: Ctx, x = X, rx = 34): void {
  c.fillStyle = 'rgba(90,60,20,.22)'; c.beginPath(); c.ellipse(x, FOOT + 1, rx, 5.5, 0, 0, Math.PI * 2); c.fill();
}
/** A filled and outlined path. */
function part(c: Ctx, fill: string, path: () => void, line = 2.6): void {
  c.beginPath(); path(); c.fillStyle = fill; c.fill();
  c.lineWidth = line; c.strokeStyle = INK; c.lineJoin = c.lineCap = 'round'; c.stroke();
}
function stroke(c: Ctx, color: string, width: number, path: () => void): void {
  c.beginPath(); path(); c.strokeStyle = color; c.lineWidth = width; c.lineJoin = c.lineCap = 'round'; c.stroke();
}
const post = (c: Ctx, x: number, from: number, to: number): void => { stroke(c, INK, 8, () => { c.moveTo(x, from); c.lineTo(x, to); }); stroke(c, '#a8713c', 4, () => { c.moveTo(x, from); c.lineTo(x, to); }); };

function chest(c: Ctx): void {
  shadow(c, X, 40);
  part(c, '#b87a45', () => c.roundRect(X - 31, FOOT - 47, 62, 24, [20, 20, 2, 2]));
  part(c, '#9a6234', () => c.roundRect(X - 31, FOOT - 27, 62, 27, [2, 2, 5, 5]));
  part(c, '#ffd84a', () => c.roundRect(X - 7, FOOT - 32, 14, 16, 3));
}
function mailbox(c: Ctx): void {
  shadow(c, X, 26);
  post(c, X, FOOT - 44, FOOT - 2);
  part(c, '#e8394d', () => c.roundRect(X - 27, FOOT - 82, 54, 36, [17, 17, 3, 3]));
  part(c, '#c22c3e', () => c.roundRect(X - 27, FOOT - 82, 25, 36, [13, 12, 0, 3]));
  part(c, '#ffd84a', () => { c.moveTo(X + 20, FOOT - 58); c.lineTo(X + 32, FOOT - 54); c.lineTo(X + 30, FOOT - 43); c.lineTo(X + 22, FOOT - 46); c.closePath(); });
  // A gull: no post in the sky either.
  stroke(c, INK, 2.4, () => { c.moveTo(X + 34, 66); c.quadraticCurveTo(X + 43, 58, X + 50, 66); c.quadraticCurveTo(X + 57, 58, X + 66, 66); });
}
function bottle(c: Ctx): void {
  shadow(c, X, 38);
  c.save(); c.translate(X, FOOT - 17); c.rotate(-0.28);
  part(c, '#bfeee2', () => c.roundRect(-36, -16, 52, 32, 13));
  part(c, '#bfeee2', () => c.roundRect(13, -8, 22, 16, 4));
  part(c, '#a8713c', () => c.roundRect(34, -7, 9, 14, 3));
  part(c, '#fff7dc', () => c.roundRect(-26, -7, 32, 14, 4), 2);
  stroke(c, '#c9a24a', 2, () => { c.moveTo(-20, -2); c.lineTo(0, -2); c.moveTo(-20, 3); c.lineTo(-6, 3); });
  c.restore();
  part(c, '#f6dca0', () => { c.moveTo(X - 40, FOOT); c.quadraticCurveTo(X - 20, FOOT - 10, X + 4, FOOT); c.closePath(); }, 0.01);
}
function podium(c: Ctx): void {
  shadow(c, X, 50);
  for (const [x, height, fill] of [[-46, 24, '#dfe5f0'], [16, 17, '#e8a66a'], [-15, 36, '#ffd84a']] as const) part(c, fill, () => c.roundRect(X + x, FOOT - height, 31, height, [4, 4, 0, 0]));
  trophy(c, X, FOOT - 36, 0.68);
}
/** A magnifying glass over a bucket: looked everywhere. */
function search(c: Ctx): void {
  shadow(c, X + 12, 38);
  part(c, '#e8394d', () => { c.moveTo(X + 10, FOOT - 27); c.lineTo(X + 44, FOOT - 27); c.lineTo(X + 39, FOOT); c.lineTo(X + 15, FOOT); c.closePath(); });
  stroke(c, INK, 2.4, () => c.arc(X + 27, FOOT - 27, 17, Math.PI, 0));
  stroke(c, INK, 8, () => { c.moveTo(X - 10, FOOT - 39); c.lineTo(X + 5, FOOT - 22); });
  part(c, '#d6f1ff', () => c.arc(X - 22, FOOT - 53, 19, 0, Math.PI * 2), 3.4);
  stroke(c, '#fff', 3, () => c.arc(X - 22, FOOT - 53, 12, Math.PI * 1.05, Math.PI * 1.45));
}
function camera(c: Ctx): void {
  shadow(c);
  stroke(c, INK, 3, () => { for (const dx of [-19, 0, 19]) { c.moveTo(X, FOOT - 33); c.lineTo(X + dx, FOOT - 1); } });
  part(c, '#ffd84a', () => c.arc(X - 9, FOOT - 70, 10, 0, Math.PI * 2));
  part(c, '#ffd84a', () => c.arc(X + 15, FOOT - 69, 8, 0, Math.PI * 2));
  part(c, '#5a6390', () => { c.moveTo(X - 24, FOOT - 46); c.lineTo(X - 40, FOOT - 60); c.lineTo(X - 40, FOOT - 28); c.lineTo(X - 24, FOOT - 42); c.closePath(); });
  part(c, '#3d4266', () => c.roundRect(X - 24, FOOT - 61, 48, 33, 6));
}
function cup(c: Ctx): void {
  shadow(c);
  trophy(c, X, FOOT, 1.25);
}
/** A sandcastle with its flag: nothing built on it yet. */
function castle(c: Ctx): void {
  shadow(c, X, 46);
  const sand = '#eac472';
  stroke(c, INK, 2.4, () => { c.moveTo(X, FOOT - 46); c.lineTo(X, FOOT - 74); });
  part(c, '#e8394d', () => { c.moveTo(X + 1, FOOT - 74); c.lineTo(X + 20, FOOT - 68); c.lineTo(X + 1, FOOT - 62); c.closePath(); }, 2);
  for (const x of [-36, 16]) part(c, sand, () => { c.moveTo(X + x, FOOT); c.lineTo(X + x, FOOT - 38); c.lineTo(X + x + 6, FOOT - 38); c.lineTo(X + x + 6, FOOT - 32); c.lineTo(X + x + 14, FOOT - 32); c.lineTo(X + x + 14, FOOT - 38); c.lineTo(X + x + 20, FOOT - 38); c.lineTo(X + x + 20, FOOT); c.closePath(); });
  part(c, sand, () => c.roundRect(X - 17, FOOT - 47, 34, 47, [4, 4, 0, 0]));
  part(c, INK, () => c.roundRect(X - 7, FOOT - 20, 14, 20, [7, 7, 0, 0]), 1);
}

export const SCENE_PROPS = { chest, mailbox, bottle, podium, search, camera, cup, castle } as const;
