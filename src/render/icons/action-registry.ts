import { ICON_GROUPS } from '../../config/icon-groups';
import { defineRegistry } from './registry';
import { glyphDrawing } from './glyph-drawing';

const sword = (turn: number, grip: string): string => `<g transform="rotate(${turn} 16 16)"><path d="M16-4l3.2 5v19h-6.4V1z" fill="#e8f1fa"/><path d="M14.2 23h3.6v8h-3.6z" fill="${grip}"/><path d="M9.5 20h13v3.4h-13z" fill="#ffd21f"/></g>`;

/** What a player can do with a friend (#2987). A registry of its own: only the friends screen loads it. */
export const drawings = {
  challenge: glyphDrawing(sword(-45, '#e63946') + sword(45, '#2f8cff')),
  watch: glyphDrawing('<path d="M2 16C9 4 23 4 30 16 23 28 9 28 2 16z" fill="#fff"/><circle cx="16" cy="16" r="6" fill="#2f8cff"/><circle cx="16" cy="16" r="2.4" fill="currentColor" stroke="none"/>'),
} as const;

export const glyphs = ICON_GROUPS.action.map(glyph => ({ ...glyph, svg: drawings[glyph.id] }));

export const registry = defineRegistry(glyphs.map(glyph => [glyph.iconId, { svg: glyph.svg }]));
