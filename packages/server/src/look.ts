import type { ProfileLook } from '@wobble/shared';

/**
 * The server's one copy of a look (#2472): the known fields, `parts` in a new array; none stays none. Every store, reply and view
 * copies a look through it, so the memory and PostgreSQL stores keep the same fields and a new look field changes only here. Which
 * items a profile may wear is `ownedLook` (profile-look.ts); a stored look is read back through `storedLook` (pg-board-entry-store.ts).
 */
export const copyLook = (look: ProfileLook | null | undefined): ProfileLook | null =>
  look ? { skin: look.skin, parts: [...look.parts], color: look.color, ball: look.ball } : null;
