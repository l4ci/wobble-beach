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
  now(): number;
  schedule(ms: number, fn: () => void): void;
  /** The cached numbers changed: screens that show them re-render. */
  changed(): void;
  /** Tell the player that a result was not booked. */
  notBooked(): void;
  careerWon?(profileId: string, opponentId: string): void;
}

/**
 * The economy read and the result queue of the signed-in account (#1346), built together: the queue's estimate feeds the
 * shown numbers, a booked result reads the economy again. A result that is not booked is told only for a live profile of the
 * signed-in account. With the switch off the client already paid the gold itself, so there is nothing to tell (AC-6), and the
 * queue takes only career confirmations, with no pending gold estimate. Other failed shadow uploads are not sent again.
 */
export function createServerEconomy(d: ServerEconomyDeps): { economy: EconomyService; queue: ResultQueue } {
  let queue: ResultQueue | null = null;
  const economy = createEconomyService({
    kv: d.kv, api: d.api, online: d.online, newRequestId: d.newRequestId, session: d.session, changed: d.changed, schedule: d.schedule,
    pending: profileId => queue?.pending(profileId) ?? 0,
  });
  const inner = createResultQueue({
    kv: d.kv, client: d.client, account: () => d.session()?.accountId ?? null, now: d.now, schedule: d.schedule,
    careerWon: d.careerWon,
    onBooked: profileId => { void economy.refresh(profileId); },
    onNotBooked: e => { if (d.session()?.accountId === e.accountId && e.participants.some(p => economy.live(p.profileId))) d.notBooked(); },
  });
  // Shadow results normally stay local (#1478). Career tickets must still retry to confirm their step;
  // keep only their career participant, with no pending gold estimate.
  queue = { ...inner, enqueue: e => {
    const participants = e.participants.flatMap(p => economy.live(p.profileId) ? [p]
      : e.career?.profileId === p.profileId ? [{ ...p, estimate: { gold: 0, xp: 0 } }] : []);
    if (participants.length) inner.enqueue({ ...e, participants });
  } };
  return { economy, queue };
}
