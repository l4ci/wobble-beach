import type { IconId } from '../../config/icon-ids';

export interface IconDefinition {
  readonly svg: string;
  /** Styles supplied by the existing DOM wrappers' CSS, needed in standalone SVG images. */
  readonly paint?: 'quest' | 'quest-check' | 'quest-saving' | 'flag';
}
export type IconRegistry<Id extends IconId = IconId> = Readonly<Partial<Record<Id, IconDefinition>>>;

/** Typed entries retain each group's exact id union without an eager all-icons barrel. */
export function defineRegistry<const Id extends IconId>(entries: readonly (readonly [Id, IconDefinition])[]): Readonly<Record<Id, IconDefinition>> {
  return Object.freeze(Object.fromEntries(entries)) as Readonly<Record<Id, IconDefinition>>;
}

export function iconDefinition<Id extends IconId>(id: NoInfer<Id>, registry: IconRegistry<Id>): IconDefinition {
  const definition = Object.hasOwn(registry, id) ? registry[id] : undefined;
  if (!definition) throw new Error(`Icon is not in this registry: ${id}`);
  return definition;
}
