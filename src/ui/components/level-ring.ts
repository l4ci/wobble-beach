import { levelProgress } from '../../profile/economy';

/** Level ring: level number in a circle, an SVG ring around it as the share of XP since the level start of the span to the next level. Ring colour `var(--p)`. */
export function levelRing(xp: number, size = 34): string {
  const { level, into, span } = levelProgress(xp);
  const sw = size >= 48 ? 6 : 4, r = Math.round(size * 0.43 * 2) / 2, c = size / 2, circ = 2 * Math.PI * r;
  const dash = circ.toFixed(1), off = (circ * (1 - into / span)).toFixed(1);
  return `<span class="lvring${size >= 48 ? ' lg' : ''}"><svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">`
    + `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="#dfe3ec" stroke-width="${sw}"/>`
    + `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="var(--p)" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${dash}" stroke-dashoffset="${off}"/>`
    + `</svg><b>${level}</b></span>`;
}
