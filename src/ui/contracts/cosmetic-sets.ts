import type { CosmeticSet } from '../../data/cosmetic-sets';

/** Cosmetic sets (#1282): the wardrobe buys and wears sets; app/profile-service.ts saves and announces. */
export interface CosmeticSetUi {
  list: readonly CosmeticSet[];
  /** Buys every missing part for the set price; false (with the purchase toast) when the set is not buyable. */
  buySet(id: string): boolean | Promise<boolean>;
  /** Equips every owned part of the set; other slots go back to their default (#1974). */
  equipSet(id: string): void;
}
