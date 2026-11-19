/** Line-style achievement glyphs on a 32 grid (approved mockup docs/design/2026-11-15-overlay-screens.html). */
const GLYPHS: Record<string, string> = {
  ball: '<circle cx="16" cy="16" r="11" fill="#fff"/><path d="M5 13c7 2 15 2 22-1M6 22c7-3 13-3 20 0M16 5c-4 7-4 15 0 22"/>',
  medal: '<path d="M11 3l5 8 5-8"/><circle cx="16" cy="20" r="8" fill="#ffd21f"/><path d="M16 15v10M12.500 20h7"/>',
  target: '<circle cx="16" cy="16" r="12" fill="#fff"/><circle cx="16" cy="16" r="7" fill="#ff7a1a"/><circle cx="16" cy="16" r="2.500" fill="#1d2340" stroke="none"/>',
  hand: '<path d="M9 17V8M13 15V5M17 15V6M21 17V9M9 17c0 7 3 10 8 10s7-4 7-9l-3-3-4 3z" fill="#ffb066"/>',
  burst: '<path d="M16 2l3 8 8-3-4 8 7 4-8 2 1 8-7-5-7 5 1-8-8-2 7-4-4-8 8 3z" fill="#ffd21f"/>',
  flame: '<path d="M16 3c2 6 8 9 8 16a8 8 0 0 1-16 0c0-3 2-5 3-7 1 2 2 3 3 3 1-4 1-8 2-12z" fill="#ff7a1a"/><path d="M16 17c2 3 4 4 4 7a4 4 0 0 1-8 0c0-3 3-4 4-7z" fill="#ffd21f"/>',
  robot: '<path d="M16 9V5"/><circle cx="16" cy="4.500" r="2" fill="#ff7a1a"/><rect x="6" y="9" width="20" height="16" rx="5" fill="#7fb8ff"/><circle cx="12" cy="16" r="2.200" fill="#1d2340" stroke="none"/><circle cx="20" cy="16" r="2.200" fill="#1d2340" stroke="none"/><path d="M12 21h8"/>',
  shield: '<path d="M16 3l10 3.500v8c0 7-5 11-10 13.500C11 25.500 6 21.500 6 14.500v-8z" fill="#7fb8ff"/><path d="M11 15l4 4 6-7"/>',
  cycle: '<path d="M26 13A10 10 0 0 0 8 11M6 19a10 10 0 0 0 18 2"/><path d="M26 5v8h-8M6 27v-8h8" fill="none"/>',
  bolt: '<path d="M18 3L8 18h7l-2 11 11-16h-8z" fill="#ffd21f"/>',
  trophy: '<path d="M9 4.500h14v8a7 7 0 0 1-14 0z" fill="#ffd21f"/><path d="M9 7.500H4c0 5.500 2 7.500 5 7.500M23 7.500h5c0 5.500-2 7.500-5 7.500"/><path d="M16 19.500v5M10 27.500h12"/>',
  bubble: '<path d="M5 6h22v15H15l-6 5v-5H5z" fill="#fff"/><path d="M10 12h12M10 16h7"/>',
  film: '<rect x="4" y="6" width="24" height="20" rx="3" fill="#cfd6e6"/><path d="M9 6v20M23 6v20M4 12h5M4 20h5M23 12h5M23 20h5"/>',
  globe: '<circle cx="16" cy="16" r="11.500" fill="#8fd0ff"/><ellipse cx="16" cy="16" rx="4.800" ry="11.500"/><path d="M4.500 16h23M6.500 10h19M6.500 22h19"/>',
  coin: '<circle cx="16" cy="16" r="12" fill="#ffc83d"/><circle cx="16" cy="16" r="7" fill="none" stroke="#d9a400"/><path d="M9 9a10 10 0 0 1 9-3" stroke="#fff3b0" stroke-linecap="round"/>',
  hat: '<path d="M6 22a10 10 0 0 1 20 0z" fill="#9b5cff"/><path d="M26 22h4M3 22h3"/><path d="M6 26h20"/>',
  people: '<circle cx="21.500" cy="11" r="4.200" fill="#ffd21f"/><path d="M14 27c0-5 3-8 7.500-8s7.500 3 7.500 8z" fill="#ff7a1a"/><circle cx="10.500" cy="12" r="4.600" fill="#ffb066"/><path d="M2.500 28c0-5.500 3.500-8.500 8-8.500s8 3 8 8.500z" fill="#2f8cff"/>',
  scroll: '<path d="M7 5h18v19a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3z" fill="#fff7e0"/><path d="M11 11h10M11 16h10M11 21h6"/>',
  clock: '<circle cx="16" cy="16" r="12" fill="#fff"/><path d="M16 8v8l5 3"/>',
  tv: '<path d="M11 4l5 5 5-5"/><rect x="4" y="9" width="24" height="17" rx="3" fill="#8fd0ff"/><path d="M9 14v8"/>',
  sun: '<circle cx="16" cy="16" r="6" fill="#ffd21f"/><path d="M16 3v4M16 25v4M3 16h4M25 16h4M7 7l3 3M22 22l3 3M25 7l-3 3M10 22l-3 3"/>',
  moon: '<path d="M20 4a12 12 0 1 0 8 17 9.500 9.500 0 0 1-8-17z" fill="#ffd21f"/>',
  fish: '<path d="M3 16c5-8 14-8 19 0-5 8-14 8-19 0z" fill="#7fb8ff"/><path d="M22 16l7-6v12z" fill="#ff7a1a"/><circle cx="10" cy="14" r="1.500" fill="#1d2340" stroke="none"/>',
  turtle: '<path d="M9 11L6 8M8 21l-3 3M21 21l3 3M6 16H3"/><circle cx="26" cy="15" r="4" fill="#ffb066"/><ellipse cx="15" cy="16" rx="9" ry="8" fill="#7fb8ff"/><path d="M12 10h6l3 6-3 6h-6l-3-6zM6 16h3M21 16h3"/>',
  post: '<path d="M8 27h16"/><path d="M11 6h10v21H11z" fill="#ffb066"/><ellipse cx="16" cy="6" rx="5" ry="3" fill="#fff7e0"/><path d="M15 12v5M18 20v4M11 18h10"/>',
  deadball: '<circle cx="17" cy="18" r="8" fill="#fff"/><path d="M10 15c5 1 9 1 14-1M17 10c-3 5-3 11 0 16"/><path d="M3 27q4-3 8 0t8 0t10 0"/><circle cx="7" cy="7" r="3" fill="#8fd0ff"/><circle cx="24" cy="4" r="1.5" fill="#8fd0ff"/>',
  zero: '<path d="M6 21C3 12 8 5 16 5s12 7 10 14l3 5c-2 4-8 1-11 3-4 2-5-2-8-1-6 2-9-2-4-5z" fill="#ffd21f"/><path d="M10 13l3 2-3 2M22 13l-3 2 3 2M13 21h6"/>',
  credits: '<rect x="5" y="11" width="23" height="17" rx="2" fill="#fff"/><path d="M4 6l22-4 1 6-22 4z" fill="#cfd6e6"/><path d="M10 5l3 5M18 3.5l3 5M10 17h13M10 22h8"/>',
  polyglot: '<path d="M14 4h15v14h-4v5l-6-5h-5z" fill="#7fb8ff"/><path d="M3 10h19v14H11l-5 5v-5H3z" fill="#fff"/><path d="M8 20l3-7 3 7M9 18h4M20 8h5M22.5 6v4"/>',
  star: '<path d="M16 3l3.800 8 8.700 1-6.500 6 1.800 8.600L16 22l-7.800 4.600L10 18 3.500 12l8.700-1z" fill="#ffd21f"/>',
  question: '<circle cx="16" cy="16" r="12" fill="#e0e5ee"/><path d="M12 13a4 4 0 1 1 6 3.500c-1.500.8-2 1.500-2 3"/><circle cx="16" cy="24" r="1.300" fill="#1d2340" stroke="none"/>',
};

/** Glyph per shipped achievement id. Only unknown ids use the star fallback. */
const GLYPH_OF: Record<string, string> = {
  games: 'ball',
  wins: 'medal',
  points: 'target',
  touches: 'hand',
  smashes: 'burst',
  smashgame: 'burst',
  rally: 'ball',
  streak: 'flame',
  bothard: 'robot',
  shutouts: 'shield',
  comebacks: 'cycle',
  turbo: 'bolt',
  bo3: 'medal',
  clean: 'shield',
  tours: 'trophy',
  reactions: 'bubble',
  replays: 'film',
  onlinewins: 'globe',
  goldearned: 'coin',
  wardrobe: 'hat',
  invites: 'people',
  rematch: 'cycle',
  houserules: 'scroll',
  newsreader: 'scroll',
  sun: 'sun',
  logoball: 'ball',
  turtle: 'turtle',
  post: 'post',
  deadball: 'deadball',
  zero: 'zero',
  credits: 'credits',
  polyglot: 'polyglot',
  fish: 'fish',
  owl: 'moon',
  time: 'clock',
  screensaver: 'tv',
};

export function achievementGlyph(id: string): string {
  const g = GLYPHS[GLYPH_OF[id] ?? 'star'] ?? GLYPHS.star ?? '';
  return `<svg class="ach-glyph" viewBox="0 0 32 32" aria-hidden="true">${g}</svg>`;
}

export const ACH_QUESTION = `<svg class="ach-glyph" viewBox="0 0 32 32" aria-hidden="true">${GLYPHS.question ?? ''}</svg>`;

/** Explicit shared star; unknown achievement ids retain the same fallback. */
export const ACH_STAR = `<svg class="ach-glyph" viewBox="0 0 32 32" aria-hidden="true">${GLYPHS.star}</svg>`;
