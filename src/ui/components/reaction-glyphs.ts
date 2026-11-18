import { glyphDrawing } from './glyph-drawing';
import { achievementGlyph } from './achievement-icons';

/** Contact-sheet proposal; game integration awaits the approved sheet. */
export const glyphs = [
  { id: 'thumbs', emoji: '👍', svg: glyphDrawing('<path d="M10 27H4V14h6l6-11c5 0 5 5 3 10h7c4 0 2 7-1 13H10z" fill="#ffb066"/><path d="M10 14v13"/>') },
  { id: 'laugh', emoji: '😂', svg: glyphDrawing('<circle cx="16" cy="16" r="12" fill="#ffd21f"/><path d="M8 12l3-2 3 2m4 0 3-2 3 2M9 18h14c-1 10-13 10-14 0z" fill="#fff"/><path d="M4 14c-7 8 3 9 3 3zm24 0c7 8-3 9-3 3z" fill="#7fb8ff"/>') },
  { id: 'handshake', emoji: '🤝', svg: glyphDrawing('<path d="M2 12l6-7 9 7 7-7 6 7-7 10-7 6-7-6z" fill="#ffb066"/><path d="M8 5l9 2 6 5-5 5-5-4-5 5m3 2 5 5m0-7 5 5"/>') },
  { id: 'sad', emoji: '😢', svg: glyphDrawing('<circle cx="16" cy="16" r="12" fill="#ffd21f"/><path d="M9 11h3m8 0h3M11 23q5-6 10 0"/><path d="M8 14c-8 10 6 10 0 0z" fill="#7fb8ff"/>') },
  { id: 'wave', emoji: '👋', svg: glyphDrawing('<path d="M9 17L5 9l3-2 5 8-3-11 4-1 4 11-1-12 4 1 1 12 3-9 4 2-4 16c-2 8-12 8-16 2l-6-5 2-4z" fill="#ffb066"/><path d="M3 3L1 8m28 15 2-4"/>') },
  { id: 'target', emoji: '🎯', svg: achievementGlyph('points') },
] as const;
