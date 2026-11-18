import { glyphDrawing } from './glyph-drawing';
import { achievementGlyph } from './achievement-icons';

/** Contact-sheet proposal; game integration awaits the approved sheet. */
export const glyphs = [
  { id: 'lock', emoji: '🔒', svg: glyphDrawing('<path d="M9 14V9a7 7 0 0 1 14 0v5"/><rect x="5" y="14" width="22" height="15" rx="3" fill="#ffd21f"/><path d="M16 20v4"/>') },
  { id: 'dice', emoji: '🎲', svg: glyphDrawing('<rect x="4" y="4" width="24" height="24" rx="5" fill="#fff"/><g fill="currentColor" stroke="none"><circle cx="10" cy="10" r="2"/><circle cx="22" cy="10" r="2"/><circle cx="16" cy="16" r="2"/><circle cx="10" cy="22" r="2"/><circle cx="22" cy="22" r="2"/></g>') },
  { id: 'person', emoji: '👤', svg: glyphDrawing('<circle cx="16" cy="10" r="7" fill="#ffb066"/><path d="M3 29c0-14 26-14 26 0z" fill="#2f8cff"/>') },
  { id: 'bot', emoji: '🤖', svg: achievementGlyph('bothard') },
  { id: 'star', emoji: '⭐', svg: achievementGlyph('unknown-contact-sheet-star') },
  { id: 'speech', emoji: '💬', svg: achievementGlyph('reactions') },
  { id: 'fire', emoji: '🔥', svg: achievementGlyph('streak') },
  { id: 'warning', emoji: '⚠️', svg: glyphDrawing('<path d="M16 3L30 28H2z" fill="#ffd21f"/><path d="M16 11v8"/><circle cx="16" cy="24" r="1.5" fill="currentColor" stroke="none"/>') },
  { id: 'shopping', emoji: '🛍️', svg: glyphDrawing('<path d="M6 11h20l3 18H3z" fill="#ff7a88"/><path d="M11 14V8a5 5 0 0 1 10 0v6"/>') },
  { id: 'left', emoji: '◀', svg: glyphDrawing('<path d="M23 4L7 16l16 12z" fill="#fff"/>') },
  { id: 'right', emoji: '▶', svg: glyphDrawing('<path d="M9 4l16 12L9 28z" fill="#fff"/>') },
] as const;
