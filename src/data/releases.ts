import { COSMETICS } from './cosmetic-records';
import type { CosmeticItem } from './items';

/** Numeric order of two `major.minor.patch` versions. */
export const compareRelease = (a: string, b: string): number => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  return (x[0]! - y[0]!) || (x[1]! - y[1]!) || (x[2]! - y[2]!);
};

/**
 * Release in which each shop item first shipped (#1061); the shop's Featured view shows the newest one.
 * Derived from the `release` of each record in `cosmetic-records.ts`, oldest first. Keys are record ids: a part id
 * (its colour variants inherit it), `color:<Name>` or a ball id.
 */
export interface Release { version: string; added: readonly string[] }

export const RELEASES: readonly Release[] = [...new Set(COSMETICS.flatMap(record => (record.release ? [record.release] : [])))]
  .sort(compareRelease)
  .map(version => ({ version, added: COSMETICS.filter(record => record.release === version).map(record => record.id) }));

const BY_KEY = new Map(RELEASES.flatMap(r => r.added.map(key => [key, r.version] as const)));

/** Release of an item: its own id first, then its part; undefined when no entry covers it. */
export const releaseOf = (item: CosmeticItem): string | undefined => BY_KEY.get(item.id) ?? ('part' in item ? BY_KEY.get(item.part) : undefined);
