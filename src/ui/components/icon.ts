import type { IconId } from '../../config/icon-ids';
import { escapeHtml } from '@wobble/shared/text';
import { iconSvgSource, type IconPalette } from '../../render/icons/svg-source';
import { iconDefinition, type IconRegistry } from '../../render/icons/registry';

/** No label means decoration. A meaningful icon requires the caller's localized text. */
export interface IconOptions {
  label?: string;
  palette?: IconPalette;
  /** Compatibility for existing wrappers whose parent supplies the exact production CSS. */
  inheritStyle?: boolean;
}

/** Preserve established wrappers. Flag images isolate upstream IDs from the host document. */
export function icon<Id extends IconId>(id: NoInfer<Id>, registry: IconRegistry<Id>, options: IconOptions = {}): string {
  const definition = iconDefinition(id, registry);
  const label = options.label?.trim();
  if (definition.paint === 'flag') {
    return `<img src="${escapeHtml(definition.url)}" alt="${escapeHtml(label ?? '')}"${label ? '' : ' aria-hidden="true"'}>`;
  }
  const markup = options.inheritStyle ? definition.svg : iconSvgSource(id, registry, { ink: 'currentColor', ...options.palette });
  if (!label) return markup;
  const accessible = markup.replace(/ aria-hidden="true"/g, '').replace(/ aria-label="[^"]*"/g, '');
  return accessible.replace('<svg ', `<svg role="img" aria-label="${escapeHtml(label)}" `);
}
