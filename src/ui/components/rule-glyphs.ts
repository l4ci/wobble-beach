import { glyphDrawing } from './glyph-drawing';
import { achievementGlyph } from './achievement-icons';

/** Contact-sheet proposal; game integration awaits the approved sheet. */
export const glyphs = [
  { id: 'custom', emoji: '🛠', svg: glyphDrawing('<path d="M8 3l6 6-5 5-6-6v6l18 15 7-7L13 4z" fill="#7fb8ff"/><path d="M22 3l7 7-5 5-3-3L7 27l-4-4L18 9l-2-3z" fill="#ffd21f"/>') },
  { id: 'turtle', emoji: '🐢', svg: achievementGlyph('turtle') },
  { id: 'bolt', emoji: '⚡', svg: achievementGlyph('turbo') },
  { id: 'rocket', emoji: '🚀', svg: glyphDrawing('<path d="M12 13C16 5 23 3 29 3c0 6-2 13-10 17z" fill="#fff"/><path d="M12 13l-7 1-2 7 11-3m5 2-1 8 7-2 1-10" fill="#ff7a1a"/><circle cx="22" cy="10" r="3" fill="#7fb8ff"/><path d="M9 21l-5 7 8-4" fill="#ffd21f"/>') },
  { id: 'moon', emoji: '🌙', svg: achievementGlyph('owl') },
  { id: 'planet', emoji: '🪐', svg: glyphDrawing('<circle cx="16" cy="16" r="9" fill="#9b5cff"/><path d="M8 9C-4 13 2 23 17 21S34 9 24 10" fill="none" stroke="#ffd21f" stroke-width="3"/>') },
  { id: 'basketball', emoji: '🏀', svg: glyphDrawing('<circle cx="16" cy="16" r="12" fill="#ff7a1a"/><path d="M4 16h24M16 4v24M7 7q17 9 0 18M25 7Q8 16 25 25"/>') },
  { id: 'bubbles', emoji: '🫧', svg: achievementGlyph('deadball') },
] as const;
