import type { ProfileStats } from '../config/types';
import type { QuestInventory, QuestState, QuestCaptureInput, QuestMatchResult } from '../config/quests';
import type { SaveResult } from '../storage/repository';
import { parseQuestState } from '../storage/quest-codec';
import { activateQuests, captureQuestMatch, settleQuestMatch } from '../profile/quest-model';
import { calendarAt } from '../profile/quest-calendar';
import { applyAward } from '../profile/economy';
import type { QuestInstance, QuestMatchCapture, QuestReduction } from '../config/quests';
export type QuestSaveStatus = 'loading' | 'saving' | 'saved' | 'error' | 'unsupported';
/** pendingReceiptIds contains exact persisted receipt strings, never plain instance IDs. */
export interface QuestView {
  state: QuestState | null;
  status: QuestSaveStatus;
  pendingReceiptIds: string[];
}
export interface QuestCreditEvent {
  profileId: string;
  gold: number;
  instanceIds: string[];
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
  unsupported: boolean;
  readyIds: Set<string>;
  status: QuestSaveStatus;
  dirty: boolean;
  pending: Map<string, QuestInstance>;
  retained: Set<Participant>;
  retryTimer: (() => void) | null;
  tries: number;
}
const instances = (state: QuestState): QuestInstance[] => [state.daily, state.weekly, ...state.archived].flatMap(p => p.quests);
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
  const valid = (entry: Entry): boolean => !disposed && entry.generation === generation && deps.getStats(entry.id) === entry.stats;
  function entryFor(id: string): Entry | null {
    const stats = deps.getStats(id), previous = entries.get(id);
    if (!stats || disposed) {
      previous?.retryTimer?.();
      entries.delete(id);
      return null;
    }
    if (previous && valid(previous)) {
      return previous;
    }
    if (previous) {
      previous.retryTimer?.();
    }
    const parsed = parseQuestState(stats.quests);
    const belongs = parsed && [parsed.daily, parsed.weekly, ...parsed.archived].every(p => p.quests.every(q => q.id === `${id}:${p.kind}:${p.key}:${q.slot}`));
    const state = belongs ? parsed : undefined, unsupported = stats.quests !== undefined && !state;
    const entry: Entry = {
      id,
      stats,
      generation,
      tail: Promise.resolve(),
      state,
      unsupported,
      readyIds: new Set(state ? instances(state).map(q => q.id) : []),
      status: unsupported ? 'unsupported' : state ? 'saved' : 'loading',
      dirty: false,
      pending: new Map(),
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
    const before = new Set(entry.state ? instances(entry.state).flatMap(q => q.receipt ? [q.receipt] : []) : []);
    for (const q of instances(reduction.state)) {
      if (q.receipt && !before.has(q.receipt)) {
        entry.pending.set(q.receipt, q);
      }
    }
    const changed = JSON.stringify(entry.state) !== JSON.stringify(reduction.state);
    entry.state = reduction.state;
    if (changed || reduction.gold) {
      entry.stats.quests = reduction.state;
      applyAward(entry.stats, { gold: reduction.gold, xp: 0 });
      entry.dirty = true;
    }
  }
  function update(entry: Entry, intentional: boolean, now = deps.now()): void {
    if (entry.unsupported) {
      return;
    }
    const inFlightInstanceIds = [...entry.retained].flatMap(p => p.capture?.instanceIds ?? []);
    reduce(entry, activateQuests(entry.state, {
      profileId: entry.id,
      now,
      zone: entry.state?.zone ?? deps.zone(),
      inventory: deps.inventory(entry.id),
      intentional,
      inFlightInstanceIds
    }));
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
    entry.status = 'saved';
    entry.tries = 0;
    entry.readyIds = new Set(entry.state ? instances(entry.state).map(q => q.id) : []);
    const newlyCredited = [...entry.pending.values()];
    entry.pending.clear();
    releaseSettled(entry);
    if (newlyCredited.length) {
      emit({
        profileId: entry.id,
        gold: newlyCredited.reduce((n, q) => n + q.gold, 0),
        instanceIds: newlyCredited.map(q => q.id)
      });
    } else {
      emit();
    }
    // Once the credit is durable, a captured prior period can be retired safely.
    update(entry, false);
    if (entry.dirty) {
      return flush(entry);
    }
    return true;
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
    clockTimer = deps.schedule(delay, () => {
      clockTimer = null;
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
        loadout: { ...input.loadout, items: [...input.loadout.items] }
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
        const startState = activateQuests(entry.state, {
          profileId: entry.id,
          now: startedAt,
          zone: entry.state?.zone ?? deps.zone(),
          inventory: deps.inventory(entry.id),
          intentional: false,
          inFlightInstanceIds: [...entry.retained].flatMap(p => p.capture?.instanceIds ?? [])
        }).state;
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
      reduce(entry, settleQuestMatch(entry.state!, participant.capture, outcome));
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
  function view(id: string): QuestView {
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
    replace,
    dispose
  };
}
export type QuestService = ReturnType<typeof createQuestService>;
