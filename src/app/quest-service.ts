import type { ProfileStats } from '../config/types';
import type { QuestInventory, QuestState, QuestCaptureInput, QuestMatchResult, QuestTypeId } from '../config/quests';
import type { SaveResult } from '../storage/repository';
import { parseQuestState } from '../storage/quest-codec';
import { activateQuests, captureQuestMatch, claimQuest, settleQuestMatch } from '../profile/quest-model';
import { calendarAt } from '../profile/quest-calendar';
import { dailyBonus, questClaimable, questEventAt } from '../profile/quest-catalogue';
import { applyAward } from '../profile/economy';
import type { QuestInstance, QuestMatchCapture, QuestReduction } from '../config/quests';
export type QuestSaveStatus = 'loading' | 'saving' | 'saved' | 'error' | 'unsupported';
/** pendingReceiptIds contains exact persisted receipt strings, never plain instance IDs. */
export interface QuestView {
  state: QuestState | null;
  status: QuestSaveStatus;
  pendingReceiptIds: string[];
}
/** `ready`: finished quests whose gold waits for the claim (#1408); `credit`: a claim paid and saved. Both only after a durable save. */
export interface QuestCreditEvent {
  kind: 'ready' | 'credit';
  profileId: string;
  gold: number;
  instanceIds: string[];
  /** The type of each quest in `instanceIds`, same order: the toast shows its icon (#1715). */
  typeIds: QuestTypeId[];
}
export interface QuestServiceDeps {
  getStats(profileId: string): ProfileStats | undefined;
  inventory(profileId: string): QuestInventory;
  activeProfileId(): string | null;
  now(): number;
  zone(): string;
  saveStats(profileId: string, stats: ProfileStats): Promise<SaveResult>;
  schedule(ms: number, run: () => void): () => void;
  reportSave(saved: Promise<SaveResult>): void;
  /**
   * Who owns the quests the player sees (#1549). `undefined`: the client (switch off, a guest, an older server): its own state.
   * Otherwise the server's economy owns them and this is its quest state, the progress that pays: null while none is read (the
   * first read pends, offline before any read) or the server has drawn none.
   */
  server?(profileId: string): QuestState | null | undefined;
  /** The page plays the guest save: no other device and no server writes these boards, so this device's clock decides alone (#3165). */
  guest?(): boolean;
  /**
   * The clock passed a daily or weekly reset while the active profile stayed open (#1549 review): the server's next period is
   * drawn and read through it (the visit). Not called at start or on activation, which tell the economy themselves.
   */
  periodChanged?(profileId: string): void;
}
interface Participant {
  entry: Entry;
  input: QuestCaptureInput;
  capture?: QuestMatchCapture;
  cancelled: boolean;
  settled: boolean;
  applied: boolean;
}
interface Entry {
  id: string;
  stats: ProfileStats;
  generation: number;
  tail: Promise<void>;
  state: QuestState | undefined;
  /** The payload in `stats` that `state` was read from or written to: another one came from a save of another tab. */
  source: unknown;
  unsupported: boolean;
  readyIds: Set<string>;
  status: QuestSaveStatus;
  dirty: boolean;
  pending: Map<string, Reward>;
  /** Quests of the current periods that reached their target since the last save and wait for their claim. */
  ready: Map<string, Reward>;
  retained: Set<Participant>;
  retryTimer: (() => void) | null;
  tries: number;
}
const instances = (state: QuestState): QuestInstance[] => [state.daily, state.weekly, ...state.archived].flatMap(p => p.quests);
/** What a claim pays and announces: a quest, or the daily bonus (#3256), which has no quest type. */
type Reward = { id: string; gold: number; receipt?: string | undefined; typeId?: QuestTypeId };
/** Every paid reward of a state, by its receipt. */
const paid = (state: QuestState | undefined): Reward[] => {
  const all: (Reward | null)[] = state ? [...instances(state), dailyBonus(state.daily)] : [];
  return all.filter((r): r is Reward => !!r?.receipt);
};
const claimable = (state: QuestState, now: number): Reward[] => {
  const bonus = dailyBonus(state.daily);
  return [...[...state.daily.quests, ...state.weekly.quests].filter(q => questClaimable(q, now)), ...(bonus?.claimable ? [bonus] : [])];
};
/** The one shape of a quest announcement, for the local count and the server's state alike. */
const questEvent = (kind: QuestCreditEvent['kind'], profileId: string, rewards: Reward[]): QuestCreditEvent => ({
  kind, profileId, gold: rewards.reduce((n, r) => n + r.gold, 0), instanceIds: rewards.map(r => r.id), typeIds: rewards.flatMap(r => r.typeId ?? []),
});
/** The client pays quest gold at the claim, never at completion (#1408). */
const CLAIM = { claim: true } as const;
const RETRY_MS = 2000, RETRY_MAX = 5;
/** Browser-free orchestration: all clocks, scheduling, mutable stats and persistence are injected. */
export function createQuestService(deps: QuestServiceDeps) {
  const entries = new Map<string, Entry>(), listeners = new Set<(event?: QuestCreditEvent) => void>();
  let generation = 0, disposed = false, clockTimer: (() => void) | null = null;
  let currentMatch: {
    participants: Participant[];
  } | null = null;
  const emit = (event?: QuestCreditEvent): void => {
    for (const listener of listeners) {
      try {
        listener(event);
      } catch { /* An observer cannot change settlement or persistence. */ }
    }
  };
  /**
   * The server's state as shown: its own daily and weekly periods, also when this device's clock already says they ended (the
   * clocks differ, or the next draw is on its way): until the server rolls them, they are the periods a claim is judged on. Its
   * archive is never shown.
   */
  const serverShown = (s: QuestState | null): QuestState | null => (s ? { ...s, archived: [] } : null);
  /** The claimable quests of the server state last seen per profile: a quest that turns claimable there is announced once. */
  const serverClaimable = new Map<string, Set<string>>();
  const valid = (entry: Entry): boolean => !disposed && entry.generation === generation && deps.getStats(entry.id) === entry.stats;
  function readState(id: string, stats: ProfileStats): Pick<Entry, 'state' | 'unsupported'> {
    const parsed = parseQuestState(stats.quests);
    const belongs = parsed && [parsed.daily, parsed.weekly, ...parsed.archived].every(p => p.quests.every(q => q.id === `${id}:${p.kind}:${p.key}:${q.slot}`));
    const state = belongs ? parsed : undefined;
    return { state, unsupported: stats.quests !== undefined && !state };
  }
  /** A save can take in the quests of another tab (`TabSafeRepository`): go on from them, never from the older copy here. */
  function follow(entry: Entry): void {
    if (entry.stats.quests === entry.source) return;
    Object.assign(entry, readState(entry.id, entry.stats));
    entry.source = entry.stats.quests;
    entry.readyIds = new Set(entry.state ? instances(entry.state).map(q => q.id) : []);
  }
  function entryFor(id: string): Entry | null {
    const stats = deps.getStats(id), previous = entries.get(id);
    if (!stats || disposed) {
      previous?.retryTimer?.();
      entries.delete(id);
      return null;
    }
    if (previous && valid(previous)) {
      if (!previous.dirty) follow(previous);
      return previous;
    }
    if (previous) {
      previous.retryTimer?.();
    }
    const { state, unsupported } = readState(id, stats);
    const entry: Entry = {
      id,
      stats,
      generation,
      tail: Promise.resolve(),
      state,
      source: stats.quests,
      unsupported,
      readyIds: new Set(state ? instances(state).map(q => q.id) : []),
      status: unsupported ? 'unsupported' : state ? 'saved' : 'loading',
      dirty: false,
      pending: new Map(),
      ready: new Map(),
      retained: new Set(),
      retryTimer: null,
      tries: 0
    };
    entries.set(id, entry);
    return entry;
  }
  function enqueue(entry: Entry, run: () => Promise<void>): Promise<void> {
    const next = entry.tail.then(async () => {
      if (valid(entry)) {
        await run();
      }
    });
    // A rejected queued operation must not poison subsequent profile operations.
    entry.tail = next.catch(() => { });
    return next;
  }
  function reduce(entry: Entry, reduction: QuestReduction): void {
    const before = new Set(paid(entry.state).map(r => r.receipt));
    for (const r of paid(reduction.state)) {
      if (!before.has(r.receipt)) {
        entry.pending.set(r.receipt!, r);
        entry.ready.delete(r.id);
      }
    }
    // A board seen for the first time announces nothing: only a quest that reaches its target here is new.
    const now = deps.now();
    const waiting = new Set(entry.state ? claimable(entry.state, now).map(q => q.id) : []);
    if (entry.state) {
      for (const q of claimable(reduction.state, now)) {
        if (!waiting.has(q.id)) entry.ready.set(q.id, q);
      }
    }
    const changed = JSON.stringify(entry.state) !== JSON.stringify(reduction.state);
    entry.state = reduction.state;
    if (changed || reduction.gold) {
      entry.stats.quests = entry.source = reduction.state;
      applyAward(entry.stats, { gold: reduction.gold, xp: 0 });
      entry.dirty = true;
    }
  }
  function update(entry: Entry, intentional: boolean, now = deps.now()): void {
    follow(entry);
    if (entry.unsupported) {
      return;
    }
    reduce(entry, activation(entry, intentional, now));
  }
  /** The quest activation of `entry` at `now`, with the instances its retained matches already hold. */
  function activation(entry: Entry, intentional: boolean, now: number): ReturnType<typeof activateQuests> {
    return activateQuests(entry.state, {
      profileId: entry.id,
      now,
      zone: entry.state?.zone ?? deps.zone(),
      inventory: deps.inventory(entry.id),
      intentional,
      inFlightInstanceIds: [...entry.retained].flatMap(p => p.capture?.instanceIds ?? []),
      event: questEventAt(now),
      ownClock: deps.guest?.() === true
    }, CLAIM);
  }
  function scheduleRetry(entry: Entry): void {
    if (!valid(entry) || entry.retryTimer || entry.tries >= RETRY_MAX) {
      return;
    }
    entry.tries++;
    entry.retryTimer = deps.schedule(RETRY_MS, () => {
      entry.retryTimer = null;
      void enqueue(entry, async () => {
        await flush(entry);
      }).catch(() => { });
    });
  }
  function releaseSettled(entry: Entry): void {
    for (const participant of entry.retained) {
      if (participant.applied || participant.cancelled) {
        entry.retained.delete(participant);
      }
    }
  }
  async function flush(entry: Entry): Promise<boolean> {
    if (!valid(entry) || entry.unsupported) {
      return false;
    }
    if (!entry.dirty) {
      return true;
    }
    entry.retryTimer?.();
    entry.retryTimer = null;
    entry.status = 'saving';
    emit();
    // The live stats object includes later purchases and ordinary awards on retry.
    // Quest gold was applied exactly once by reduce(), never by this write path.
    let saved: Promise<SaveResult>;
    try {
      saved = Promise.resolve(deps.saveStats(entry.id, entry.stats)).catch(() => ({ ok: false, reason: 'local' } as const));
    } catch {
      saved = Promise.resolve({ ok: false, reason: 'local' });
    }
    deps.reportSave(saved);
    const result = await saved;
    if (!valid(entry)) {
      return false;
    }
    if (!result.ok) {
      entry.status = 'error';
      scheduleRetry(entry);
      emit();
      return false;
    }
    entry.dirty = false;
    follow(entry);
    entry.status = 'saved';
    entry.tries = 0;
    entry.readyIds = new Set(entry.state ? instances(entry.state).map(q => q.id) : []);
    const newlyCredited = [...entry.pending.values()], newlyReady = [...entry.ready.values()].filter(r => 'claimable' in r || questClaimable(r as QuestInstance, deps.now()));
    entry.pending.clear();
    entry.ready.clear();
    releaseSettled(entry);
    const announce = (kind: QuestCreditEvent['kind'], rewards: Reward[]): void => emit(questEvent(kind, entry.id, rewards));
    // While the server owns the quests, its state announces them (`serverChanged`), not the local count.
    if (newlyReady.length && deps.server?.(entry.id) === undefined) announce('ready', newlyReady);
    if (newlyCredited.length) announce('credit', newlyCredited);
    if (!newlyReady.length && !newlyCredited.length) emit();
    // Once the credit is durable, a captured prior period can be retired safely.
    update(entry, false);
    if (entry.dirty) {
      return flush(entry);
    }
    return true;
  }
  /** The daily and weekly key the clock last saw per active profile, in its quests' zone. */
  const periods = new Map<string, string>();
  const periodOf = (id: string): string | null => {
    const zone = entryFor(id)?.state?.zone;
    if (!zone) return null;
    const cal = calendarAt(deps.now(), zone);
    return `${cal.day}|${cal.week}`;
  };
  function tickPeriod(): void {
    const id = deps.activeProfileId();
    const now = id ? periodOf(id) : null;
    if (!id || now === null) return;
    const before = periods.get(id);
    periods.set(id, now);
    if (before !== undefined && before !== now) deps.periodChanged?.(id);
  }
  function armClock(): void {
    clockTimer?.();
    clockTimer = null;
    if (disposed) {
      return;
    }
    const targets = new Set<string>();
    const active = deps.activeProfileId();
    if (active) {
      targets.add(active);
    }
    for (const entry of entries.values()) {
      if (entry.retained.size) {
        targets.add(entry.id);
      }
    }
    if (!targets.size) {
      return;
    }
    let delay = 60000;
    for (const id of targets) {
      const state = entryFor(id)?.state;
      if (state) {
        const next = calendarAt(deps.now(), state.zone);
        delay = Math.min(delay, Math.max(1, Math.min(next.nextDaily, next.nextWeekly) - deps.now()));
      }
    }
    if (active && !periods.has(active)) {
      const now = periodOf(active);
      if (now !== null) periods.set(active, now);
    }
    clockTimer = deps.schedule(delay, () => {
      clockTimer = null;
      tickPeriod();
      void refresh().catch(() => { });
    });
  }
  async function activate(id: string, intentional = true): Promise<void> {
    const entry = entryFor(id);
    if (!entry) {
      return;
    }
    const activatedAt = deps.now();
    await enqueue(entry, async () => {
      if (intentional) {
        entry.tries = 0;
        entry.retryTimer?.();
        entry.retryTimer = null;
      }
      update(entry, intentional, activatedAt);
      await flush(entry);
    });
    armClock();
  }
  async function refresh(): Promise<void> {
    const ids = new Set<string>();
    const active = deps.activeProfileId();
    if (active) {
      ids.add(active);
    }
    for (const entry of entries.values()) {
      if (entry.retained.size) {
        ids.add(entry.id);
      }
    }
    await Promise.all([...ids].map(id => activate(id, false)));
    armClock();
  }
  function start(inputs: readonly QuestCaptureInput[]): void {
    abandon();
    const startedAt = deps.now();
    const seen = new Set<string>(), participants: Participant[] = [];
    for (const input of inputs) {
      if (seen.has(input.profileId)) {
        continue;
      }
      seen.add(input.profileId);
      const entry = entryFor(input.profileId);
      if (!entry) {
        continue;
      }
      const snapshot: QuestCaptureInput = {
        ...input,
        rules: { ...input.rules, custom: { ...input.rules.custom } },
        loadout: { ...input.loadout, items: [...input.loadout.items] },
        ...(input.event ? { event: { ...input.event } } : {})
      };
      const participant: Participant = {
        entry,
        input: snapshot,
        cancelled: false,
        settled: false,
        applied: false
      };
      // Reserve assignment IDs at the actual start, before any pending write can
      // cross midnight. The sequence is allocated later, after earlier results.
      if (!entry.unsupported && (entry.state?.settlementSequence ?? 0) < Number.MAX_SAFE_INTEGER) {
        const startState = activation(entry, false, startedAt).state;
        participant.capture = captureQuestMatch(startState, snapshot);
      }
      participants.push(participant);
      entry.retained.add(participant);
      void enqueue(entry, async () => {
        update(entry, false, startedAt);
        await flush(entry);
        if (!valid(entry) || participant.cancelled || !entry.state || entry.unsupported) {
          return;
        }
        if (entry.state.settlementSequence >= Number.MAX_SAFE_INTEGER) {
          participant.capture = undefined;
          return;
        }
        const capture = participant.capture;
        if (capture) {
          capture.sequence = entry.state.settlementSequence + 1;
          capture.instanceIds = capture.instanceIds.filter(id => entry.readyIds.has(id));
          if (!capture.instanceIds.length) {
            participant.capture = undefined;
          }
        }
      }).catch(() => { });
    }
    currentMatch = { participants };
    armClock();
  }
  async function settle(result: QuestMatchResult): Promise<void> {
    const match = currentMatch;
    if (!match) {
      return;
    }
    currentMatch = null;
    // Mark synchronously: toMainMenu/abandon immediately after settlement cannot
    // discard the pending write or a start capture still queued behind activation.
    for (const participant of match.participants) {
      participant.settled = true;
    }
    const outcome: QuestMatchResult = {
      ...result,
      setScores: result.setScores.map(s => [s[0], s[1]] as const),
      touches: [...result.touches],
      smashes: [...result.smashes]
    };
    await Promise.all(match.participants.map(participant => enqueue(participant.entry, async () => {
      const entry = participant.entry;
      if (participant.cancelled || !participant.capture || !entry.state || entry.unsupported) {
        entry.retained.delete(participant);
        return;
      }
      update(entry, false);
      reduce(entry, settleQuestMatch(entry.state!, participant.capture, outcome, CLAIM));
      participant.applied = true;
      await flush(entry);
    })));
    armClock();
  }
  function abandon(): void {
    const match = currentMatch;
    currentMatch = null;
    if (!match) {
      return;
    }
    for (const participant of match.participants) {
      participant.cancelled = true;
      participant.entry.retained.delete(participant);
      void enqueue(participant.entry, async () => {
        update(participant.entry, false);
        await flush(participant.entry);
      }).catch(() => { });
    }
    armClock();
  }
  async function retry(id: string): Promise<void> {
    const entry = entryFor(id);
    if (!entry) {
      return;
    }
    await enqueue(entry, async () => {
      entry.tries = 0;
      await flush(entry);
    });
    armClock();
  }
  /**
   * The claim button (#1408): pays a finished quest once through the save queue. The period and the receipt are checked again in
   * the queue: a reset that passed since the row was drawn rolls the board first, so a late press pays nothing and only repaints.
   * `unpaid` stores the receipt but adds no gold: the server booked it (#1346). Resolves with the gold paid once it is saved; 0 when nothing was paid or the save failed (the retry then saves and confirms it).
   * `booked` is the server's gold: when this device's older progress stores no receipt, the payment is announced from it.
   */
  async function claim(id: string, instanceId: string, opts: { unpaid?: boolean; booked?: number } = {}): Promise<number> {
    const entry = entryFor(id);
    if (!entry) {
      return 0;
    }
    let gold = 0, unannounced = opts.booked;
    await enqueue(entry, async () => {
      if (entry.unsupported || !entry.state) {
        return;
      }
      update(entry, false);
      const reduction = claimQuest(entry.state!, instanceId, deps.now());
      if (reduction.gold) unannounced = 0;
      // `unpaid` (#1346): the server booked the gold; the receipt is stored, the balance is not touched.
      reduce(entry, opts.unpaid ? { ...reduction, gold: 0 } : reduction);
      if (await flush(entry)) gold = reduction.gold;
    });
    if (unannounced) emit(questEvent('credit', id, [{ id: instanceId, gold: unannounced }]));
    armClock();
    return gold;
  }
  function replace(): void {
    generation++;
    currentMatch = null;
    clockTimer?.();
    clockTimer = null;
    for (const entry of entries.values()) {
      entry.retryTimer?.();
    }
    entries.clear();
    emit();
  }
  function dispose(): void {
    replace();
    disposed = true;
    listeners.clear();
  }
  /**
   * The server's quest state of `id` may have changed (an economy read): repaints, and announces each quest that turned claimable
   * there since the last call. The first state seen announces nothing, as a board seen for the first time.
   */
  function serverChanged(id: string): void {
    const s = deps.server?.(id);
    if (s === undefined) { serverClaimable.delete(id); emit(); return; }
    const shown = serverShown(s), now = shown ? claimable(shown, deps.now()) : [], before = serverClaimable.get(id);
    serverClaimable.set(id, new Set(now.map(q => q.id)));
    const fresh = before ? now.filter(q => !before.has(q.id)) : [];
    if (fresh.length) emit(questEvent('ready', id, fresh));
    else emit();
  }
  function view(id: string): QuestView {
    const server = deps.server?.(id);
    if (server !== undefined) {
      const state = serverShown(server);
      return { state, status: state ? 'saved' : 'loading', pendingReceiptIds: [] };
    }
    const entry = entryFor(id);
    if (!entry) {
      return {
        state: null,
        status: 'loading',
        pendingReceiptIds: []
      };
    }
    const ready = entry.state && [...entry.state.daily.quests, ...entry.state.weekly.quests].every(q => entry.readyIds.has(q.id));
    return {
      state: ready ? entry.state! : null,
      status: entry.status,
      pendingReceiptIds: [...entry.pending.keys()]
    };
  }
  return {
    view,
    serverChanged,
    subscribe(listener: (event?: QuestCreditEvent) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    activate,
    refresh,
    start,
    settle,
    abandon,
    retry,
    claim,
    replace,
    dispose
  };
}
