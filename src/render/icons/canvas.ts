import type { IconId } from '../../config/icon-ids';
import type { IconRegistry } from './registry';
import { iconSvgSource, type IconPalette } from './svg-source';
export { iconSvgSource as canvasIconSource } from './svg-source';

/** Load once before a frame loop; callers own the lifetime/cache of the prepared image. */
export async function prepareCanvasIcon<Id extends IconId>(id: NoInfer<Id>, registry: IconRegistry<Id>, palette?: IconPalette): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(iconSvgSource(id, registry, palette))}`;
  await image.decode();
  return image;
}

/** Coordinates and size are explicit, so callers retain control of the canvas transform. */
export function drawCanvasIcon(context: CanvasRenderingContext2D, image: CanvasImageSource, x: number, y: number, width: number, height = width): void {
  context.drawImage(image, x, y, width, height);
}

/** Drawings decoded on first request and kept; see `onDemandDrawings`. */
export interface OnDemandDrawings<Key extends string> {
  /** Starts the decode of each key never requested. Cheap for known keys, so a frame may call it on every draw. */
  request(keys: Iterable<Key>): void;
  /** Requests the keys and settles when each is decoded, failed or timed out; never rejects. */
  prepare(keys: Iterable<Key>): Promise<void>;
  /** The decoded drawing; null when never requested, still decoding, failed or timed out. */
  image(key: Key): HTMLImageElement | null;
  /** True while a requested drawing still decodes, at most `timeoutMs`: callers hold back what would show it. */
  held(key: Key): boolean;
}

/**
 * Decode only what a frame needs (#1460). Every decoded SVG image stays a live SVG document in the page: Blink keeps
 * data: images in its resource cache even after the last reference is gone. Each live SVG document adds a fixed cost
 * to every main-thread task, so decoding every drawing up front slows each message and timer of the page.
 */
export function onDemandDrawings<Key extends string>(decode: (key: Key) => Promise<HTMLImageElement>, timeoutMs: number): OnDemandDrawings<Key> {
  interface Entry { image: HTMLImageElement | null; held: boolean; settled: Promise<void> }
  const entries = new Map<Key, Entry>();
  const entry = (key: Key): Entry => {
    const known = entries.get(key);
    if (known) return known;
    const created: Entry = { image: null, held: true, settled: Promise.resolve() };
    // A drawing that fails to decode is left out; one that stalls stops being held after the timeout and shows once it is ready.
    const decoded = decode(key).then(image => { created.image = image; }, () => undefined);
    created.settled = Promise.race([decoded, new Promise<void>(resolve => { setTimeout(resolve, timeoutMs); })]).then(() => { created.held = false; });
    entries.set(key, created);
    return created;
  };
  return {
    request(keys) { for (const key of keys) entry(key); },
    prepare(keys) { return Promise.all(Array.from(keys, key => entry(key).settled)).then(() => undefined); },
    image: key => entries.get(key)?.image ?? null,
    held: key => entries.get(key)?.held ?? false,
  };
}
