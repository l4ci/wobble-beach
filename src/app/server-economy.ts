import type { KeyValueStore } from '../storage/kv-repository';
import { createEconomyService, type EconomyService } from './economy-service';
import { createResultQueue, type ResultQueue } from './result-queue';
import type { AccountRequests } from './account-request';
import type { TicketClient } from './online/match-ticket';

export interface ServerEconomyDeps {
  kv: KeyValueStore;
  /** The signed-in request, with the economy deadline. */
  api: AccountRequests;
  online(): boolean;
  newRequestId(): string;
  client: Pick<TicketClient, 'submit' | 'status'>;
  session(): { accountId: string; csrfToken: string } | null;
  /** An account device whose identity read got no answer (#2520); see `EconomyDeps.unconfirmed`. */
  unconfirmed?(): boolean;
  now(): number;
  schedule(ms: number, fn: () => void): void;
  /** The cached numbers changed: screens that show them re-render. */
  changed(): void;
  /** Tell the player that the result of this ticket was not booked for these live profiles. */
  notBooked(ticketId: string, profileIds: string[]): void;
  /** Confirmed match receipt, after re-reading the booked economy. */
  booked?(profileId: string, xpBefore: number, xpAfter: number): void;
  careerWon?(profileId: string, opponentId: string): void;
}

/**
 * The economy read and the result queue of the signed-in account (#1346), built together: the queue's estimate feeds the
 * shown numbers, a booked result reads the economy again. A result that is not booked is told only for a live profile of the
 * signed-in account. With the switch off the client already paid the gold itself, so there is nothing to tell (AC-6), and the
 * queue takes only career confirmations, with no pending gold estimate. Other failed shadow uploads are not sent again.
 * `refused`: the same news for a log the server refused at its first send (#2788), for profiles of the signed-in account.
 */
export function createServerEconomy(d: ServerEconomyDeps): { economy: EconomyService; queue: ResultQueue; refused(ticketId: string, profileIds: string[]): void } {
  let queue: ResultQueue | null = null;
  const before = new Map<string, number>();
  const confirmed = new Map<string, { accountId: string; profileId: string; xp: number }>();
  const keyOf = (accountId: string, profileId: string): string => `${accountId}:${profileId}`;
  // Retain a confirmed receipt across a failed read: the economy's automatic retry completes its notification.
  function announceConfirmed(): void {
    for (const [key, pending] of confirmed) {
      if (d.session()?.accountId !== pending.accountId) continue;
      const xp = economy.view(pending.profileId)?.xp;
      if (xp === undefined || xp <= pending.xp) continue;
      confirmed.delete(key);
      d.booked?.(pending.profileId, pending.xp, xp);
    }
  }
  const economy = createEconomyService({
    kv: d.kv, api: d.api, online: d.online, newRequestId: d.newRequestId, session: d.session, unconfirmed: d.unconfirmed,
    changed: () => { d.changed(); announceConfirmed(); }, schedule: d.schedule,
    pending: profileId => queue?.pending(profileId) ?? 0,
  });
  function booked(profileId: string): void {
    const accountId = d.session()?.accountId;
    if (!accountId) return;
    const key = keyOf(accountId, profileId), xp = before.get(key) ?? economy.view(profileId)?.xp;
    before.delete(key);
    if (xp !== undefined && !confirmed.has(key)) confirmed.set(key, { accountId, profileId, xp });
    void economy.refresh(profileId).then(() => {
      announceConfirmed();
      // A successful unchanged read (for example a no-XP ending) is complete too. Only failed reads wait for recovery.
      if (d.session()?.accountId === accountId && economy.mode(profileId) === 'live') confirmed.delete(key);
    });
  }
  function refused(ticketId: string, profileIds: string[]): void {
    const live = profileIds.filter(id => economy.live(id));
    if (live.length) d.notBooked(ticketId, live);
  }
  const inner = createResultQueue({
    kv: d.kv, client: d.client, account: () => d.session()?.accountId ?? null, now: d.now, schedule: d.schedule,
    careerWon: d.careerWon,
    onBooked: booked,
    onNotBooked: e => {
      for (const p of e.participants) before.delete(keyOf(e.accountId, p.profileId));
      if (d.session()?.accountId === e.accountId) refused(e.ticketId, e.participants.map(p => p.profileId));
    },
  });
  // Shadow career tickets still retry to confirm their step, without estimating rewards.
  queue = { ...inner, enqueue: e => {
    const participants = e.participants.flatMap(p => economy.live(p.profileId) ? [p]
      : e.career?.profileId === p.profileId ? [{ ...p, estimate: { gold: 0, xp: 0 } }] : []);
    if (!participants.length) return;
    for (const p of participants) {
      const key = keyOf(e.accountId, p.profileId), xp = economy.view(p.profileId)?.xp;
      if (!before.has(key) && xp !== undefined) before.set(key, xp);
    }
    inner.enqueue({ ...e, participants });
  } };
  return { economy: { ...economy, settled: profileId => { if (economy.guarded(profileId)) booked(profileId); } }, queue, refused };
}
