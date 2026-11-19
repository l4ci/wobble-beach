import { defineRegistry } from './registry';
import { glyphDrawing } from './glyph-drawing';

/** Approved drawings. Group names may alias a shared achievement drawing. */
export const glyphs = [
  { id: 'gamepad', iconId: 'device:gamepad', svg: glyphDrawing('<path d="M10 8h12c4 0 5 7 6 13s-3 7-7 1H11c-4 6-8 5-7-1s2-13 6-13z" fill="#7fb8ff"/><path d="M8 15h6m-3-3v6"/><circle cx="22" cy="14" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="18" r="1.5" fill="currentColor" stroke="none"/>') },
  { id: 'mouse', iconId: 'device:mouse', svg: glyphDrawing('<rect x="7" y="3" width="18" height="26" rx="9" fill="#fff"/><path d="M7 14h18M16 3v11"/><path d="M16 7v3" stroke="#ff7a1a"/>') },
  { id: 'keyboard', iconId: 'device:keyboard', svg: glyphDrawing('<rect x="2" y="7" width="28" height="19" rx="3" fill="#fff"/><path d="M7 12h1m4 0h1m4 0h1m4 0h2M7 17h1m4 0h1m4 0h1m4 0h2M9 22h14"/>') },
  { id: 'touch', iconId: 'device:touch', svg: glyphDrawing('<path d="M13 19V9a3 3 0 0 1 6 0v7c8-2 10 3 7 8l-3 5H13l-7-8c-3-4 1-6 4-3l3 3" fill="#ffb066"/><path d="M5 10l2-3M12 3V1m10 4 2-2"/>') },
  { id: 'tilt', iconId: 'device:tilt', svg: glyphDrawing('<path d="M6 28L27 4v24z" fill="#ffd21f"/><path d="M16 22l6-7v7z" fill="#fff"/><path d="M6 6v10m-3-3 3 3 3-3M20 5h7"/>') },
] as const;

export const registry = defineRegistry(Object.fromEntries(glyphs.map(glyph => [glyph.iconId, { svg: glyph.svg }])));
