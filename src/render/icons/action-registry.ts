import { ICON_GROUPS } from '../../config/icon-groups';
import { defineRegistry } from './registry';
import { glyphDrawing } from './glyph-drawing';


/** What a player can do with a friend (#2987). A registry of its own: only the friends screen loads it. */
export const drawings = {
  challenge: glyphDrawing('<circle cx="16" cy="16" r="13" fill="#fff"/><path d="M16 16c-2-6 0-11 5-12.100M16 16c6 2 10 1 12.800-2M16 16c-4 4-5 8-3 12.600M9 6c4 3 9 4 16 2.600M27.500 22c-4 0-8 3-10 7M3.100 14c1 5 4 8 8.400 9.500"/>'),
  watch: glyphDrawing('<path d="M2 16C9 4 23 4 30 16 23 28 9 28 2 16z" fill="#fff"/><circle cx="16" cy="16" r="6" fill="#2f8cff"/><circle cx="16" cy="16" r="2.4" fill="currentColor" stroke="none"/>'),
} as const;

export const glyphs = ICON_GROUPS.action.map(glyph => ({ ...glyph, svg: drawings[glyph.id] }));

export const registry = defineRegistry(glyphs.map(glyph => [glyph.iconId, { svg: glyph.svg }]));
