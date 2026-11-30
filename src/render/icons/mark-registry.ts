import { ICON_GROUPS } from '../../config/icon-groups';
import { defineRegistry } from './registry';
import { glyphDrawing } from './glyph-drawing';
import { registry as achievements } from './achievement-registry';

/** Approved drawings. Group names may alias a shared achievement drawing. */
export const drawings = {
  info: glyphDrawing('<circle cx="16" cy="16" r="12" fill="#8fd0ff"/><path d="M16 15v9M13 24h6"/><circle cx="16" cy="9" r="1.5" fill="currentColor" stroke="none"/>'),
  lock: glyphDrawing('<path d="M9 14V9a7 7 0 0 1 14 0v5"/><rect x="5" y="14" width="22" height="15" rx="3" fill="#ffd21f"/><path d="M16 20v4"/>'),
  dice: glyphDrawing('<rect x="4" y="4" width="24" height="24" rx="5" fill="#fff"/><g fill="currentColor" stroke="none"><circle cx="10" cy="10" r="2"/><circle cx="22" cy="10" r="2"/><circle cx="16" cy="16" r="2"/><circle cx="10" cy="22" r="2"/><circle cx="22" cy="22" r="2"/></g>'),
  person: glyphDrawing('<circle cx="16" cy="10" r="7" fill="#ffb066"/><path d="M3 29c0-14 26-14 26 0z" fill="#2f8cff"/>'),
  bot: achievements['achievement:robot']!.svg,
  star: achievements['achievement:star']!.svg,
  speech: achievements['achievement:bubble']!.svg,
  fire: achievements['achievement:flame']!.svg,
  warning: glyphDrawing('<path d="M16 3L30 28H2z" fill="#ffd21f"/><path d="M16 11v8"/><circle cx="16" cy="24" r="1.5" fill="currentColor" stroke="none"/>'),
  shopping: glyphDrawing('<path d="M6 11h20l3 18H3z" fill="#ff7a88"/><path d="M11 14V8a5 5 0 0 1 10 0v6"/>'),
  left: glyphDrawing('<path d="M23 4L7 16l16 12z" fill="#fff"/>'),
  right: glyphDrawing('<path d="M9 4l16 12L9 28z" fill="#fff"/>'),
  // A screen with the four corners pushed outwards: the page fills the whole display (#1721).
  fullscreen: glyphDrawing('<rect x="8" y="9" width="16" height="14" rx="2" fill="#8fd0ff"/><path d="M3 10V4h6m14 0h6v6m0 12v6h-6M9 28H3v-6"/>'),
} as const;

export const glyphs = ICON_GROUPS.mark.map(glyph => ({ ...glyph, svg: drawings[glyph.id] }));

export const registry = defineRegistry(glyphs.map(glyph => [glyph.iconId, glyph.iconId.startsWith('achievement:')
  ? achievements[glyph.iconId as keyof typeof achievements]! : { svg: glyph.svg }]));
