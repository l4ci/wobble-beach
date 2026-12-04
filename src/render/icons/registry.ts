import type { IconId } from '../../config/icon-ids';

/** An inline drawing; `paint` names styles supplied by the existing DOM wrappers' CSS, needed in standalone SVG images. */
export interface DrawnIcon {
  readonly svg: string;
  readonly paint?: 'quest' | 'quest-check' | 'quest-saving';
}
/** A country flag: an unchanged upstream SVG file, fetched when shown (#1878). */
export interface FlagIcon {
  readonly url: string;
  readonly paint: 'flag';
}
export type IconDefinition = DrawnIcon | FlagIcon;
export type IconRegistry<Id extends IconId = IconId> = Readonly<Partial<Record<Id, IconDefinition>>>;

/** Typed entries retain each group's exact id union without an eager all-icons barrel. Drawn icons unless a registry names its definition type. */
export function defineRegistry<const Id extends IconId, Definition extends IconDefinition = DrawnIcon>(entries: readonly (readonly [Id, NoInfer<Definition>])[]): Readonly<Record<Id, Definition>> {
  return Object.freeze(Object.fromEntries(entries)) as Readonly<Record<Id, Definition>>;
}

export function iconDefinition<Id extends IconId>(id: NoInfer<Id>, registry: IconRegistry<Id>): IconDefinition {
  const definition = Object.hasOwn(registry, id) ? registry[id] : undefined;
  if (!definition) throw new Error(`Icon is not in this registry: ${id}`);
  return definition;
}
