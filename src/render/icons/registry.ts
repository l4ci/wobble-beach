import type { IconId } from '../../config/icon-ids';

export interface IconDefinition {
  readonly svg: string;
  /** Styles supplied by the existing DOM wrappers' CSS, needed in standalone SVG images. */
  readonly paint?: 'quest' | 'quest-check' | 'quest-saving' | 'flag';
}
export type IconRegistry = Readonly<Partial<Record<IconId, IconDefinition>>>;

/** Each consumer imports its group explicitly; there is deliberately no eager all-icons barrel. */
export function defineRegistry(entries: Record<string, IconDefinition>): IconRegistry {
  return Object.freeze(entries);
}

export function iconDefinition(id: IconId, registry: IconRegistry): IconDefinition {
  const definition = Object.hasOwn(registry, id) ? registry[id] : undefined;
  if (!definition) throw new Error(`Icon is not in this registry: ${id}`);
  return definition;
}
