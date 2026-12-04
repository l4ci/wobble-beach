import type { IconId } from '../../config/icon-ids';
import { iconDefinition, type IconRegistry } from './registry';

/** Canvas has no inherited CSS. Callers may supply their resolved theme colours. */
export interface IconPalette { ink?: string; sun?: string; questRed?: string }
const XML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const xml = (text: string): string => text.replace(/[&<>"']/g, character => XML_ESCAPES[character]);

/** The original paths are untouched; only the root presentation and quest colour classes are resolved. */
export function iconSvgSource<Id extends IconId>(id: NoInfer<Id>, registry: IconRegistry<Id>, palette: IconPalette = {}): string {
  const definition = iconDefinition(id, registry);
  if (definition.paint === 'flag') throw new Error(`A flag is an image file, not inline SVG: ${id}`);
  const { svg, paint } = definition;
  const ink = xml(palette.ink ?? '#1d2340');
  const sun = xml(palette.sun ?? '#ffd21f');
  const red = xml(palette.questRed ?? '#e63946');
  const strokeWidth = paint === 'quest' ? 2 : paint === 'quest-check' ? 3.4 : paint === 'quest-saving' ? 1.8 : 2.2;
  const rootEnd = svg.indexOf('>');
  // Legacy wrapper classes include layout, padding and badges; standalone drawings must not inherit them.
  const root = svg.slice(0, rootEnd).replace(/ class="[^"]*"/, '');
  const defaults: Record<string, string> = {
    xmlns: 'http://www.w3.org/2000/svg', 'aria-hidden': 'true', focusable: 'false', ...(ink === 'currentColor' ? {} : { color: ink }), fill: 'none', stroke: ink,
    'stroke-width': String(strokeWidth), 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  };
  const attributes = Object.entries(defaults).filter(([name]) => !root.includes(` ${name}="`))
    .map(([name, value]) => ` ${name}="${value}"`).join('');
  const colors: Record<string, string> = { white: '#fff', sun, red, ink };
  return (root + attributes + svg.slice(rootEnd)).replace(/class="qi-(white|sun|red|ink)"/g, (_match, color: string) =>
    `fill="${colors[color]}"${color === 'ink' ? ' stroke="none"' : ''}`);
}


/** What an `<img>` or canvas image loads: the flag's own file, or the resolved drawing as a data URL. */
export function iconImageUrl<Id extends IconId>(id: NoInfer<Id>, registry: IconRegistry<Id>, palette?: IconPalette): string {
  const definition = iconDefinition(id, registry);
  return definition.paint === 'flag' ? definition.url : `data:image/svg+xml,${encodeURIComponent(iconSvgSource(id, registry, palette))}`;
}
