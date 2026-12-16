import type { QuestState } from '../config/quests';
import { calendarAt } from '../profile/quest-calendar';
import type { AccountReply } from './account-request';

/** At most six attempts per profile and client day; allow a device clock ahead of the server to catch up. */
export const REVISIT_MS = [30_000, 60_000, 120_000, 300_000, 600_000] as const;
export const VISIT_ATTEMPTS = 6;

interface VisitDeps {
  accountId(): string | null;
  guarded(profileId: string): boolean;
  live(profileId: string): boolean;
  offline(): boolean;
  /** Inside a refusal's Retry-After window (#2531): the visit waits like an offline one, for the read after the window. */
  held?(): boolean;
  quests(profileId: string): QuestState | null | undefined;
  stale(quests: QuestState | null | undefined): boolean;
  read(profileId: string): Promise<void>;
  sendVisit(profileId: string): Promise<AccountReply>;
  now(): number;
  zone(): string;
  schedule?(ms: number, run: () => void): void;
}

/** Visit policy only: reads and visit requests report through the economy service's cache and network state. */
export function createEconomyVisits(deps: VisitDeps) {
  interface VisitDay { done: boolean; attempts: number; next: number; timer: boolean }
  const days = new Map<string, VisitDay>(), visiting = new Map<string, Promise<boolean>>();
  /** Activations that could not go out: the next read sends their visit. */
  const owed = new Set<string>();
  const dayKey = (accountId: string, profileId: string): string =>
    `${accountId}\u0000${profileId}\u0000${calendarAt(deps.now(), deps.quests(profileId)?.zone ?? deps.zone()).day}`;

  function attemptVisit(profileId: string): Promise<boolean> {
    const accountId = deps.accountId();
    if (accountId === null || !deps.guarded(profileId)) return Promise.resolve(false);
    if (deps.offline() || deps.held?.()) { owed.add(profileId); return Promise.resolve(false); }
    const key = dayKey(accountId, profileId), day = days.get(key) ?? { done: false, attempts: 0, next: 0, timer: false };
    const running = visiting.get(key);
    if (running) return running;
    if (day.done || day.attempts >= VISIT_ATTEMPTS || deps.now() < day.next) return Promise.resolve(false);
    day.attempts++;
    day.next = deps.now() + REVISIT_MS[Math.min(day.attempts - 1, REVISIT_MS.length - 1)]!;
    days.set(key, day);
    const sent = (async () => {
      const res = await deps.sendVisit(profileId);
      if (res.kind === 'signed-out') return false;
      if (res.status === 0) { owed.add(profileId); return false; }
      owed.delete(profileId);
      return res.status === 204;
    })().finally(() => visiting.delete(key));
    visiting.set(key, sent);
    return sent;
  }

  /** Stop once a read shows current periods; otherwise schedule one bounded re-visit. */
  function afterVisit(profileId: string): void {
    const accountId = deps.accountId();
    if (accountId === null) return;
    const key = dayKey(accountId, profileId), day = days.get(key);
    if (!day || day.done) return;
    const q = deps.quests(profileId);
    if (q && !deps.stale(q)) { day.done = true; return; }
    if (!q || day.timer || day.attempts >= VISIT_ATTEMPTS || !deps.schedule) return;
    day.timer = true;
    deps.schedule(Math.max(0, day.next - deps.now()), () => { day.timer = false; void visit(profileId); });
  }

  async function refresh(profileId: string): Promise<void> {
    await deps.read(profileId);
    // The new period may have begun offline or while the tab stayed open.
    if (deps.live(profileId) && (owed.has(profileId) || deps.stale(deps.quests(profileId))) && (await attemptVisit(profileId))) {
      await deps.read(profileId);
      afterVisit(profileId);
    }
  }

  async function visit(profileId: string): Promise<void> {
    // Before the read when the server may own the profile, else after the first read confirms it.
    const first = deps.guarded(profileId);
    let sent = first && (await attemptVisit(profileId));
    await deps.read(profileId);
    if (!first && deps.live(profileId)) { sent = await attemptVisit(profileId); if (sent) await deps.read(profileId); }
    if (sent) afterVisit(profileId);
  }

  return { refresh, visit };
}
