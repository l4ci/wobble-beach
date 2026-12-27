import { ITEMS, itemById, normSkinRef } from '../../data/items';
import { defaultSkinRef } from '../../config/skin';
import type { SkinRef } from '../../config/types';
import { HEAD_SHAPES } from './head-shapes';
import { EYE_STYLES } from './eyes';
import { PART_FILES } from './part-files';
import type { EyeStyle, PartFrame, Skin, SkinPart } from './types';

/** Helpers and colour constants may live beside drawings; only overlay parts enter the index. */
function isSkinPart(value: unknown): value is SkinPart {
  if (!value || typeof value !== 'object') return false;
  const part = value as Record<string, unknown>;
  return typeof part.id === 'string' && typeof part.draw === 'function' && typeof part.swatch === 'string'
    && typeof part.anchor === 'string' && ['hair', 'head-top', 'eye-line', 'mouth', 'neck', 'body'].includes(part.anchor);
}

/** The overlay parts a module in `parts/` exports; `scripts/gen-part-files.mjs` and its guard test read files with it. */
export const skinPartsOf = (module: Record<string, unknown>): SkinPart[] => Object.values(module).filter(isSkinPart);

/**
 * Part drawings load on demand (#2091): one chunk per file in `parts/`, so the first paint carries only the parts the
 * menu figure wears. `PART_FILES` (generated, `pnpm gen:part-files`) names the file of each part id.
 */
const loaders = import.meta.glob<Record<string, unknown>>('./parts/*.ts');
const fileKey = (file: string): string => `./parts/${file}.ts`;
const loading = new Map<string, Promise<void>>();
const loadedFiles = new Set<string>();
let everything: Promise<void> | null = null;

/** Drawing lookup of the loaded parts, filled as their files arrive. Wardrobe/shop order comes from cosmetic records, never this index. */
export const PARTS: Record<string, SkinPart> = {};

function loadFile(key: string): Promise<void> {
  let pending = loading.get(key);
  if (!pending) {
    const load = loaders[key];
    if (!load) return Promise.reject(new Error(`Missing skin part file ${key}; run pnpm gen:part-files`));
    pending = load().then(module => {
      for (const part of skinPartsOf(module)) {
        if (part.id in PARTS) throw new Error(`Duplicate skin part id: ${part.id}`);
        PARTS[part.id] = part;
      }
      loadedFiles.add(key);
    });
    loading.set(key, pending);
    pending.catch(() => { loading.delete(key); });   // a failed fetch is tried again by the next load
  }
  return pending;
}

/** Files the overlay items of `refs` draw from; head shapes and eyes live outside `parts/`. */
function filesOf(refs: readonly SkinRef[]): Set<string> {
  const files = new Set<string>();
  for (const ref of refs) for (const id of normSkinRef(ref).parts) {
    const item = itemById(id), file = item && PART_FILES[item.part];
    if (file) files.add(fileKey(file));
  }
  return files;
}

/** Loads the part files `refs` draw; resolves at once when all are there. */
export async function loadSkinParts(refs: readonly SkinRef[]): Promise<void> {
  await Promise.all([...filesOf(refs)].map(loadFile));
}

/** Loads every part file (wardrobe, shop and thumbnails, random bot looks, test builds); one shared load. */
export function loadAllSkinParts(): Promise<void> {
  everything ??= Promise.all(Object.keys(loaders).map(loadFile)).then(() => {}, (error: unknown) => { everything = null; throw error; });
  return everything;
}

/** True when every part file `refs` draw is loaded: `resolveSkin` on them does not throw. */
export function skinPartsLoaded(refs: readonly SkinRef[]): boolean {
  for (const file of filesOf(refs)) if (!loadedFiles.has(file)) return false;
  return true;
}

/** True once every part file is loaded. */
export function allSkinPartsLoaded(): boolean { return loadedFiles.size === Object.keys(loaders).length; }

export const DEFAULT_SKIN_REF: SkinRef = defaultSkinRef();

/** Base colour of a part or eye style for its untinted swatch dot; undefined for an unknown id or a part not loaded yet (swatch screens wait for `loadAllSkinParts`). */
export function partSwatch(part: string): string | undefined {
  return (PARTS[part] as SkinPart | undefined)?.swatch ?? (EYE_STYLES[part] as EyeStyle | undefined)?.swatch;
}

/** One part per part item, with the variant colour, built on first access; standard items share the base part. */
const ITEM_PARTS = new Map<string, SkinPart>();

/** Overlay part of an item (with the variant colour); head shapes, eyes and unknown ids have none. Throws while the part's file is not loaded. */
export function partForItem(id: string): SkinPart | undefined {
  const hit = ITEM_PARTS.get(id);
  if (hit) return hit;
  const item = itemById(id);
  if (!item || item.slot === 'headShape' || item.slot === 'eyes' || !PART_FILES[item.part]) return undefined;
  const base = PARTS[item.part] as SkinPart | undefined;
  if (!base) throw new Error(`Skin part "${item.part}" (item "${id}") is not loaded; await loadSkinParts() before drawing it`);
  const tint = item.tint;
  const part: SkinPart = tint ? { ...base, tint,
    draw: (ctx, f) => base.draw(ctx, { ...f, tint }),
    ...(base.drawOver ? { drawOver: (ctx: CanvasRenderingContext2D, f: PartFrame) => base.drawOver!(ctx, { ...f, tint }) } : {}),
    ...(base.drawBehind ? { drawBehind: (ctx: CanvasRenderingContext2D, f: PartFrame) => base.drawBehind!(ctx, { ...f, tint }) } : {}),
  } : base;
  ITEM_PARTS.set(id, part);
  return part;
}

const ITEM_EYES: Record<string, EyeStyle> = Object.fromEntries(
  ITEMS.filter(i => i.slot === 'eyes').map(i => [i.id, { ...EYE_STYLES[i.part], tint: i.tint }]),
);

/** Eyes item → eye description; not an overlay part. */
export function eyesForItem(id: string): EyeStyle | undefined { return ITEM_EYES[id]; }

const RESOLVED = new WeakMap<SkinRef, { id: string; parts: readonly string[]; skin: Skin }>();

/** Saved selection (item ids) → drawable skin. `normSkinRef` decides validity (catalogue, at most one eyes item); every catalogue item has a drawing (items.test.ts).
 *  The parts must be loaded (`loadSkinParts`), otherwise the call throws: no frame draws a skin with a missing part (#2091).
 *  Cached per `SkinRef` object: the same reference returns the same skin object (do not mutate it). If a reference is changed in place, the call recomputes. */
export function resolveSkin(ref: SkinRef): Skin {
  const hit = RESOLVED.get(ref);
  if (hit && hit.id === ref.id && hit.parts.length === ref.parts.length && hit.parts.every((p, i) => p === ref.parts[i])) return hit.skin;
  const { id, parts } = normSkinRef(ref);
  const skinParts = parts.filter(p => !ITEM_EYES[p]).map(p => partForItem(p)!);
  const headShape = skinParts.find(p => p.headShape)?.headShape ?? HEAD_SHAPES[id];
  const eyes = parts.find(p => ITEM_EYES[p]); // normSkinRef allows at most one eyes item
  const skin: Skin = { id: headShape.id, headShape, parts: skinParts,
    ...(eyes ? { eyes: ITEM_EYES[eyes] } : {}) };
  RESOLVED.set(ref, { id: ref.id, parts: [...ref.parts], skin });
  return skin;
}
