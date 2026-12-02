import type { ReferralInvitationReply } from '@wobble/shared/protocol';
import { readPendingReferral, type ReferralIntake, type ReferralKv } from '../net/referral';
import type { ReferralOfferUi, ReferralOfferView } from '../ui/contracts/referral-offer';

export interface ReferralOfferDeps {
  /** The invite link's code taken off the address at boot; it lives in memory only until the player answers. */
  code: string | null;
  intake: Pick<ReferralIntake, 'capture' | 'flush'>;
  /** The store and key the intake keeps its code under: a code kept there already wins, so the link asks nothing. */
  kv: ReferralKv;
  key: string;
  /** True while no account is signed in (`identity.view.session === null`). */
  guest(): boolean;
  /** The inviter's name and the gold (`readReferralInvitation`); null for an unknown code, offline or without an API. */
  read(code: string): Promise<ReferralInvitationReply | null>;
}

export interface ReferralOffer extends ReferralOfferUi {
  /** After the cloud start: flushes a kept code as before, then asks a guest about the link's code. Runs once. */
  start(): Promise<void>;
}

/**
 * Ask first (#1806): an invite link's code is stored (local storage, then the server) only after the player accepts. A
 * decline, no answer, a signed-in player, a code already kept or an unreadable invitation drop the code without a trace.
 */
export function createReferralOffer(deps: ReferralOfferDeps): ReferralOffer {
  let link = deps.code;
  let code: string | null = null;
  let offer: ReferralOfferView | null = null;
  const listeners = new Set<() => void>();
  const changed = (): void => { for (const fn of listeners) fn(); };
  function clear(): string | null {
    const was = code;
    code = null;
    if (offer) { offer = null; changed(); }
    return was;
  }
  return {
    get offer() { return offer; },
    async start() {
      const taken = link;
      link = null;
      const kept = readPendingReferral(deps.kv, deps.key) !== null;
      void deps.intake.flush();
      if (!taken || kept || !deps.guest()) return;
      const reply = await deps.read(taken);
      if (!reply || !deps.guest()) return;
      code = taken;
      offer = { name: reply.name, gold: reply.gold };
      changed();
    },
    accept() {
      const accepted = clear();
      if (!accepted) return;
      deps.intake.capture(accepted);
      void deps.intake.flush();
    },
    decline() { clear(); },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
