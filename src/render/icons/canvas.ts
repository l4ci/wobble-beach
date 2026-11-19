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
