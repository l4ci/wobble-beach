import { defineRegistry } from './registry';
import { glyphDrawing } from './glyph-drawing';
import { registry as achievements } from './achievement-registry';

/** Approved drawings. Group names may alias a shared achievement drawing. */
export const glyphs = [
  { id: 'lock', iconId: 'mark:lock', svg: glyphDrawing('<path d="M9 14V9a7 7 0 0 1 14 0v5"/><rect x="5" y="14" width="22" height="15" rx="3" fill="#ffd21f"/><path d="M16 20v4"/>') },
  { id: 'dice', iconId: 'mark:dice', svg: glyphDrawing('<rect x="4" y="4" width="24" height="24" rx="5" fill="#fff"/><g fill="currentColor" stroke="none"><circle cx="10" cy="10" r="2"/><circle cx="22" cy="10" r="2"/><circle cx="16" cy="16" r="2"/><circle cx="10" cy="22" r="2"/><circle cx="22" cy="22" r="2"/></g>') },
  { id: 'person', iconId: 'mark:person', svg: glyphDrawing('<circle cx="16" cy="10" r="7" fill="#ffb066"/><path d="M3 29c0-14 26-14 26 0z" fill="#2f8cff"/>') },
  { id: 'bot', iconId: 'achievement:robot', svg: achievements['achievement:robot']!.svg },
  { id: 'star', iconId: 'achievement:star', svg: achievements['achievement:star']!.svg },
  { id: 'speech', iconId: 'achievement:bubble', svg: achievements['achievement:bubble']!.svg },
  { id: 'fire', iconId: 'achievement:flame', svg: achievements['achievement:flame']!.svg },
  { id: 'warning', iconId: 'mark:warning', svg: glyphDrawing('<path d="M16 3L30 28H2z" fill="#ffd21f"/><path d="M16 11v8"/><circle cx="16" cy="24" r="1.5" fill="currentColor" stroke="none"/>') },
  { id: 'shopping', iconId: 'mark:shopping', svg: glyphDrawing('<path d="M6 11h20l3 18H3z" fill="#ff7a88"/><path d="M11 14V8a5 5 0 0 1 10 0v6"/>') },
  { id: 'left', iconId: 'mark:left', svg: glyphDrawing('<path d="M23 4L7 16l16 12z" fill="#fff"/>') },
  { id: 'right', iconId: 'mark:right', svg: glyphDrawing('<path d="M9 4l16 12L9 28z" fill="#fff"/>') },
] as const;

export const registry = defineRegistry(Object.fromEntries(glyphs.map(glyph => [glyph.iconId, glyph.iconId.startsWith('achievement:')
  ? achievements[glyph.iconId as keyof typeof achievements]! : { svg: glyph.svg }])));
