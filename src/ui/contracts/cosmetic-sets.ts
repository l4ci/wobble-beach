import type { CosmeticSet } from '../../data/cosmetic-sets';

/** Cosmetic sets (#1282): the wardrobe buys and wears sets; app/profile-service.ts saves and announces. */
export interface CosmeticSetUi {
  list: readonly CosmeticSet[];
  /** Buys every missing part for the set price; false (with the purchase toast) when the set is not buyable. */
  buySet(id: string): boolean | Promise<boolean>;
  /** Equips every owned part of the set; other slots go back to their default (#1974). */
  equipSet(id: string): void;
  /** Shows on the menu figure what `equipSet` would wear; never saved. */
  previewSet(id: string): void;
}

/** The player's own sets (#2687): five slots of the active profile. Only an account's save holds them. */
export interface OutfitUi {
  /** `signed-out`: the slots show the way to sign in. `off`: no accounts in this game, or the account is not settled yet. */
  state(): 'on' | 'signed-out' | 'off';
  /** Saves the worn outfit into a slot, over what it held; the caller has asked before. */
  save(slot: number): void;
  /** Wears a used slot as a whole. */
  wear(slot: number): void;
  /** Shows a used slot on the menu figure; never saved. `ProfileActions.clearPreview` ends it. */
  preview(slot: number): void;
  signIn(): void;
}
