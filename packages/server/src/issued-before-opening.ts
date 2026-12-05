/** A ticket predates the open economy epoch; equality counts normally, and no open epoch excludes nothing. */
export const issuedBeforeOpening = (issuedAt: number, openedAt: number | null): boolean =>
  openedAt !== null && issuedAt < openedAt;
