/** What a screen does while a purchase waits for the server and once it has the answer. */
export interface PurchaseSteps { pending(): void; done(bought: boolean): void }

/**
 * Runs the answer of a buy port (`buyItem`, `buySet`) through one flow (#2099).
 * A local purchase answers at once; a live profile buys through the server and answers later (#1346),
 * so the screen renders its "Buying…" state in `pending` and finishes when the answer comes.
 */
export function runPurchase(bought: boolean | Promise<boolean>, on: PurchaseSteps): void {
  if (typeof bought === 'boolean') { on.done(bought); return; }
  on.pending();
  void bought.then(on.done);
}
