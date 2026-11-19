import { ICON_GROUPS } from '../../config/icon-groups';
import { defineRegistry } from './registry';
import { glyphDrawing } from './glyph-drawing';
import { registry as achievements } from './achievement-registry';

/** Approved drawings. Group names may alias a shared achievement drawing. */
export const drawings = {
  custom: glyphDrawing('<path d="M8 3l6 6-5 5-6-6v6l18 15 7-7L13 4z" fill="#7fb8ff"/><path d="M22 3l7 7-5 5-3-3L7 27l-4-4L18 9l-2-3z" fill="#ffd21f"/>'),
  turtle: achievements['achievement:turtle']!.svg,
  bolt: achievements['achievement:bolt']!.svg,
  rocket: glyphDrawing('<path d="M12 13C16 5 23 3 29 3c0 6-2 13-10 17z" fill="#fff"/><path d="M12 13l-7 1-2 7 11-3m5 2-1 8 7-2 1-10" fill="#ff7a1a"/><circle cx="22" cy="10" r="3" fill="#7fb8ff"/><path d="M9 21l-5 7 8-4" fill="#ffd21f"/>'),
  moon: achievements['achievement:moon']!.svg,
  planet: glyphDrawing('<circle cx="16" cy="16" r="9" fill="#9b5cff"/><path d="M7 11C-3 15 1 23 16 21s19-12 9-11l2 3c4 0-3 5-12 6S3 17 8 14z" fill="#ffd21f"/>'),
  basketball: glyphDrawing('<circle cx="16" cy="16" r="12" fill="#ff7a1a"/><path d="M4 16h24M16 4v24M7 7q17 9 0 18M25 7Q8 16 25 25"/>'),
  bubbles: achievements['achievement:deadball']!.svg,
} as const;

export const glyphs = ICON_GROUPS.rule.map(glyph => ({ ...glyph, svg: drawings[glyph.id] }));

export const registry = defineRegistry(glyphs.map(glyph => [glyph.iconId, glyph.iconId.startsWith('achievement:')
  ? achievements[glyph.iconId as keyof typeof achievements]! : { svg: glyph.svg }]));
