import { isRunCard, RUN_BONUSES, type RunCard, type RunChoice, type RunBonusId } from '../../config/run-bonuses';
import { RUN_CARD_PAY } from '../../data/economy';

/** Drawings of the Bonus Run (#2976): the round mark and the card picture of each bonus, and the three pictures that explain a run. */
const INK = '#1d2340';
const BODY = 'M-31-28C-31-48-21-58-19-78-18-90-13-97-9-95-5-93-4-89 0-89 5-89 7-96 11-94 16-92 18-86 19-78 21-58 31-48 31-28 31-8 17 0 0 0-17 0-31-8-31-28Z';
const g = (d: string): string => `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const MARK: Readonly<Record<RunBonusId, string>> = {
  feet: g(`<path d="M9 8h7l2 6 8 4q4 2 3 7H9z" fill="#ff7a1a"/><path d="M3 11h3M2 17h4M3 23h3"/>`),
  jump: g(`<path d="M16 3l10 10h-6v9h-8v-9H6z" fill="#ffd21f"/><path d="M5 28h22"/>`),
  body: g(`<path d="M4 27C4 13 9 5 16 5s12 8 12 22z" fill="#2f8cff"/><circle cx="12.5" cy="15" r="1.8" fill="${INK}" stroke="none"/><circle cx="20" cy="15" r="1.8" fill="${INK}" stroke="none"/>`),
  hit: g(`<path d="M16 2l4 8 9-2-5 8 6 7-9 0-3 8-5-7-9 3 3-9-6-6 9-1z" fill="#ffd21f"/>`),
  touch: g(`<circle cx="13" cy="18" r="10" fill="#fff"/><path d="M13 13v10M8 18h10"/><path d="M25 4v8M21 8h8"/>`),
  float: g(`<path d="M4 14a12 10 0 0124 0z" fill="#fff"/><path d="M4 14l12 14 12-14M12 14l4 14 4-14"/>`),
  start: g(`<path d="M8 29V4"/><path d="M8 5h18l-5 6 5 6H8z" fill="#d34330"/>`),
  second: g(`<path d="M16 28C2 18 3 7 10 6q4 0 6 5 2-5 6-5c7 1 8 12-6 22z" fill="#ff5d7a"/>`),
  boots: g(`<circle cx="16" cy="8" r="4"/><path d="M9 13h14l5 15H4z" fill="#cfd6e6"/>`),
  dizzy: g(`<path d="M17 17q-3 0-2-3 3-3 6 1 2 6-5 8-9 0-9-9 2-9 12-8 9 3 8 12-2 9-10 10"/>`),
  net: g(`<path d="M5 12h22v11H5z" fill="#fff"/><path d="M5 17.5h22M12.3 12v11M19.7 12v11M5 9v20M27 9v20M16 1v6m-3-3l3 3 3-3"/>`),
  slow: g(`<path d="M8 3h16M8 29h16M10 3c0 9 12 9 12 26M22 3c0 9-12 9-12 26" /><path d="M11 27q5-7 10 0z" fill="#ffd21f"/>`),
  ball: g(`<circle cx="16" cy="16" r="13" fill="#ffd21f"/><path d="M16 16Q8 10 10 4M16 16q10-2 13 3M16 16q0 9-6 12"/>`),
  feather: g(`<path d="M5 28L20 12"/><path d="M9 23C6 12 14 4 27 4c1 12-6 21-18 19z" fill="#fff"/><path d="M9 23L22 9M14 18h6M17 14V9"/>`),
};
export const bonusMarkSvg = (id: RunBonusId): string => MARK[id];

/** A wobble, drawn: feet at x,y; k = size; ghost = dashed outline only, the state before. */
function wobble(x: number, y: number, k: number, look: 'you' | 'rival' = 'you', o: { ghost?: boolean; dizzy?: boolean; tilt?: number } = {}): string {
  if (o.ghost) return `<path transform="translate(${x} ${y}) scale(${k})" d="${BODY}" fill="rgba(255,255,255,.35)" stroke="${INK}" stroke-width="${2.5 / k}" stroke-dasharray="${6 / k} ${5 / k}"/>`;
  const [fill, shade, edge] = look === 'you' ? ['#2f8cff', '#0a6cf0', '#0b4fb0'] : ['#ff4fa3', '#ff1284', '#c00a63'];
  const eyes = o.dizzy ? `<path d="M-2-73l8 8m0-8l-8 8M10-73l8 8m0-8l-8 8" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`
    : `<ellipse cx="2" cy="-68" rx="6" ry="5" fill="#fff"/><ellipse cx="15" cy="-68" rx="5" ry="5" fill="#fff"/><circle cx="4" cy="-68" r="2.8" fill="${INK}"/><circle cx="16.5" cy="-68" r="2.8" fill="${INK}"/>`;
  return `<g transform="translate(${x} ${y}) scale(${look === 'you' ? k : -k} ${k}) rotate(${o.tilt || 0})"><path d="${BODY}" fill="${fill}"/><path d="M-31-28C-20-41 20-41 31-28 31-8 17 0 0 0-17 0-31-8-31-28Z" fill="${shade}"/><path d="${BODY}" fill="none" stroke="${edge}" stroke-width="3"/><ellipse cx="-9" cy="-80" rx="6" ry="3.6" transform="rotate(-35 -9 -80)" fill="#fff"/>${eyes}<path d="${o.dizzy ? 'M3-54q3-4 6 0t6 0' : 'M4-56q5 5 11 0'}" fill="none" stroke="${edge}" stroke-width="2.4" stroke-linecap="round"/></g>`;
}
function ball(x: number, y: number, r: number, ghost = false): string {
  if (ghost) return `<circle cx="${x}" cy="${y}" r="${r}" fill="rgba(255,255,255,.3)" stroke="${INK}" stroke-width="2.5" stroke-dasharray="6 5"/>`;
  const at = (a: number): string => `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`;
  const parts = [0, 1, 2, 3, 4, 5].map(i => `<path d="M0 0L${at(i * Math.PI / 3)}A${r} ${r} 0 0 1 ${at((i + 1) * Math.PI / 3)}Z" fill="${['#2f8cff', '#fff', '#ffd21f'][i % 3]}"/>`).join('');
  return `<g transform="translate(${x} ${y}) rotate(18)">${parts}<circle r="${r}" fill="none" stroke="#1b3f78" stroke-width="${Math.max(1.6, r / 14)}"/><circle r="${r * .17}" fill="#fff"/></g>`;
}
const net = (x: number, ground: number, h: number, w: number): string => `<rect x="${x - w / 2}" y="${ground - h}" width="${w}" height="${h}" rx="${w / 2.4}" fill="#a9b1bf" stroke="#4b5366" stroke-width="${w / 7}"/><path d="M${x - w / 2} ${ground - h + w}h${w}" stroke="#d34330" stroke-width="${w / 4}"/><ellipse cx="${x}" cy="${ground}" rx="${w * 1.1}" ry="${w / 3}" fill="#3b4254"/>`;
const G = 74;
const arrow = (d: string, color = INK): string => `<path d="${d}" fill="none" stroke="${color}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`;
const PICTURE: Readonly<Record<RunBonusId, () => string>> = {
  feet: () => arrow('M10 44h20M6 56h22M12 68h16', '#fff') + wobble(62, G, .62, 'you', { tilt: 9 }) + arrow('M88 50h20m-8-8l8 8-8 8'),
  jump: () => wobble(40, G, .46, 'you', { ghost: true }) + wobble(72, G - 25, .46) + arrow('M100 66V30m-8 8l8-8 8 8') + `<path d="M62 74h24" stroke="${INK}" stroke-width="2" opacity=".35"/>`,
  body: () => wobble(60, G, .7) + wobble(60, G, .48, 'you', { ghost: true }),
  hit: () => wobble(28, G, .6) + arrow('M52 40l12-6M54 52l14-2M50 28l9-10', '#fff') + ball(84, 27, 13) + arrow('M100 18l10-6'),
  touch: () => wobble(30, G, .56) + [58, 74, 90].map(x => `<circle cx="${x}" cy="52" r="6" fill="#fff" stroke="${INK}" stroke-width="2.4"/>`).join('') + `<circle cx="107" cy="52" r="8" fill="#ffd21f" stroke="${INK}" stroke-width="2.6"/><path d="M107 48v8M103 52h8" stroke="${INK}" stroke-width="2.4"/>` + ball(62, 22, 11),
  float: () => `<path d="M32 32a28 22 0 0156 0z" fill="#fff" stroke="${INK}" stroke-width="2.6"/><path d="M33 33l24 14M87 33L63 47" stroke="${INK}" stroke-width="2"/>` + wobble(60, G - 3, .42),
  start: () => `<text x="60" y="52" text-anchor="middle" font-family="Luckiest Guy" font-size="40" fill="#fff" stroke="${INK}" stroke-width="6" paint-order="stroke">1 : 0</text>`,
  second: () => wobble(38, G, .56) + `<path transform="translate(66 22) scale(1.35)" d="M16 28C2 18 3 7 10 6q4 0 6 5 2-5 6-5c7 1 8 12-6 22z" fill="#ff5d7a" stroke="${INK}" stroke-width="2.2"/>`,
  boots: () => wobble(66, G, .58, 'rival') + `<path d="M34 74l4-15h12l4 15z" fill="#cfd6e6" stroke="${INK}" stroke-width="2.4"/><circle cx="44" cy="55" r="4" fill="none" stroke="${INK}" stroke-width="2.4"/>` + `<path d="M54 68l6-2" stroke="${INK}" stroke-width="2.4"/>`,
  dizzy: () => wobble(60, G, .62, 'rival', { dizzy: true }) + [[30, 22], [88, 20], [96, 44]].map(([x, y]) => `<path transform="translate(${x} ${y}) scale(.36)" d="M0-16l5 10 11 1-8 8 2 12-10-6-10 6 2-12-8-8 11-1z" fill="#ffd21f" stroke="${INK}" stroke-width="5"/>`).join(''),
  net: () => `<rect x="56" y="16" width="8" height="58" rx="3" fill="rgba(255,255,255,.35)" stroke="${INK}" stroke-width="2" stroke-dasharray="5 4"/>` + net(60, G, 42, 8) + arrow('M80 18v20m-6-7l6 7 6-7') + wobble(26, G, .44) + wobble(98, G, .44, 'rival'),
  slow: () => `<path d="M14 58Q50-4 86 34" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="1 8" stroke-linecap="round"/>` + ball(88, 38, 14) + `<g transform="translate(20 50) scale(.72)">${MARK.slow.replace('<svg', `<svg x="0" y="0" width="32" height="32" color="${INK}"`)}</g>`,
  ball: () => ball(60, 40, 29) + ball(60, 40, 18, true),
  feather: () => ball(74, 34, 14) + `<path d="M74 52v18" stroke="${INK}" stroke-width="3" stroke-dasharray="2 6" stroke-linecap="round"/><g transform="translate(18 18) scale(1.2)">${MARK.feather.replace('<svg', `<svg width="32" height="32" color="${INK}"`)}</g>`,
};
/** What a bonus changes: dashed is before, solid is after. */
const COIN = `<circle cx="40" cy="42" r="21" fill="#ffd21f" stroke="${INK}" stroke-width="4"/><circle cx="40" cy="42" r="14" fill="none" stroke="#b97700" stroke-width="2.5"/><path d="M40 33v18M36 37h7a4 4 0 0 1 0 9h-7" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`;
const STAR = `<path transform="translate(-1 3) scale(.88)" d="M38 17l7.5 15.5 17 2.3-12.4 12 3 17L38 55.5 22.9 63.8l3-17-12.4-12 17-2.3z" fill="#8f6bff" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`;
/** The picture of a gold or XP card (#3093): what it is and how much. */
const cardPicture = (card: RunCard): string => `${card === 'gold' ? COIN : STAR}<text x="90" y="54" text-anchor="middle" font-family="Luckiest Guy" font-size="27" fill="#fff" stroke="${INK}" stroke-width="6" paint-order="stroke">+${RUN_CARD_PAY[card][card]}</text>`;
export const bonusPictureSvg = (id: RunChoice): string => `<svg class="br-pic" viewBox="0 0 120 84" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><rect x="-180" y="-180" width="480" height="${G + 174}" fill="${{ you: '#a9dcff', rival: '#ffcfa8', both: '#b6ecd6', card: '#d9d3ff' }[isRunCard(id) ? 'card' : RUN_BONUSES[id].group]}"/><rect x="-180" y="${G - 6}" width="480" height="220" fill="#ffe2a0"/>${isRunCard(id) ? cardPicture(id) : PICTURE[id]()}</svg>`;

/** Win a match, choose a bonus, meet a stronger rival. */
export const RUN_STEPS: readonly string[] = [
  `<svg viewBox="0 0 120 70" aria-hidden="true"><rect width="120" height="70" fill="#a9dcff"/><rect y="56" width="120" height="14" fill="#ffe2a0"/>${net(60, 62, 34, 7)}${wobble(28, 62, .44)}${wobble(94, 62, .44, 'rival')}${ball(44, 16, 9)}</svg>`,
  `<svg viewBox="0 0 120 70" aria-hidden="true"><rect width="120" height="70" fill="#b6ecd6"/>${(['body', 'dizzy', 'feather'] as const).map((id, i) => `<g transform="translate(${9 + i * 36} ${i === 1 ? 9 : 15})"><rect width="30" height="42" rx="6" fill="${['#d6e8ff', '#ffd9c2', '#fff'][i]}" stroke="${INK}" stroke-width="2.6"/>${MARK[id].replace('<svg', `<svg x="4" y="10" width="22" height="22" color="${INK}"`)}</g>`).join('')}</svg>`,
  `<svg viewBox="0 0 120 70" aria-hidden="true"><rect width="120" height="70" fill="#ffcfa8"/><rect y="58" width="120" height="12" fill="#ffe2a0"/>${wobble(24, 63, .34, 'rival')}${wobble(56, 63, .47, 'rival')}${wobble(94, 63, .6, 'rival')}</svg>`,
];
