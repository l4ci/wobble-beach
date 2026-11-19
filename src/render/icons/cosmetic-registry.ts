import { defineRegistry } from './registry';
import { glyphDrawing } from './glyph-drawing';
import { registry as achievements } from './achievement-registry';

/** Approved drawings. Group names may alias a shared achievement drawing. */
export const glyphs = [
  { id: 'palette', iconId: 'cosmetic:palette', svg: glyphDrawing('<path d="M28 15C30 5 16 0 8 6S0 24 9 28c5 2 8-1 6-5s2-5 5-3 7 0 8-5z" fill="#fff7e0"/><circle cx="9" cy="13" r="2.5" fill="#2f8cff"/><circle cx="16" cy="8" r="2.5" fill="#ff7a1a"/><circle cx="23" cy="12" r="2.5" fill="#ffd21f"/>') },
  { id: 'ball', iconId: 'achievement:ball', svg: achievements['achievement:ball']!.svg },
  { id: 'hair', iconId: 'cosmetic:hair', svg: glyphDrawing('<path d="M5 28V16C0 7 10 2 15 5c8-6 16 3 12 12v11l-7-5-5 5-5-5z" fill="#9b5cff"/><path d="M10 9l-1 10M17 8v11M23 10l1 9"/>') },
  { id: 'cap', iconId: 'cosmetic:cap', svg: glyphDrawing('<path d="M5 22V15a11 11 0 0 1 22 0v7z" fill="#2f8cff"/><path d="M5 22h22c6 0 4 5-2 5H8" fill="#7fb8ff"/><path d="M16 4v17"/>') },
  { id: 'eyes', iconId: 'cosmetic:eyes', svg: glyphDrawing('<ellipse cx="9" cy="16" rx="7" ry="10" fill="#fff"/><ellipse cx="23" cy="16" rx="7" ry="10" fill="#fff"/><ellipse cx="11" cy="17" rx="3" ry="5" fill="currentColor" stroke="none"/><ellipse cx="25" cy="17" rx="3" ry="5" fill="currentColor" stroke="none"/>') },
  { id: 'glasses', iconId: 'cosmetic:glasses', svg: glyphDrawing('<path d="M3 11h11v7a5.5 5.5 0 0 1-11 0zm15 0h11v7a5.5 5.5 0 0 1-11 0z" fill="#2f8cff"/><path d="M14 14h4M1 9l2 6m28-6-2 6M5 13l5 6m10-6 5 6"/>') },
  { id: 'mouth', iconId: 'cosmetic:mouth', svg: glyphDrawing('<path d="M2 16l9-8 5 3 5-3 9 8-8 8H10z" fill="#ff7a88"/><path d="M3 16h26M10 24l6-3 6 3"/>') },
  { id: 'lei', iconId: 'cosmetic:lei', svg: glyphDrawing('<path d="M16 27C3 27 0 14 6 8l5 5c-3 5 0 8 5 8s8-3 5-8l5-5c6 6 3 19-10 19z" fill="#35c780"/><path d="M16 3l3 5 6-1-2 6 4 4-7 1-4 5-4-5-7-1 4-4-2-6 6 1z" fill="#ff7a88"/><circle cx="16" cy="13" r="3" fill="#ffd21f"/>') },
  { id: 'body', iconId: 'cosmetic:body', svg: glyphDrawing('<path d="M10 4h12l8 8-5 5-3-3v14H10V14l-3 3-5-5z" fill="#fff"/><path d="M11 4l9 15M21 4l-9 15M10 20h12"/><path d="M15 20l-3 8m5-8 3 8"/>') },
] as const;

export const registry = defineRegistry(Object.fromEntries(glyphs.map(glyph => [glyph.iconId, glyph.iconId.startsWith('achievement:')
  ? achievements[glyph.iconId as keyof typeof achievements]! : { svg: glyph.svg }])));
