import { COLOR_NAMES } from '../data/colors';
import { baseItemId, itemById } from '../data/items';
import { ballById } from '../data/balls';
import type {
  QuestActivation, QuestState, QuestReduction, QuestPeriod, QuestInstance,
  QuestInventory, QuestCaptureInput, QuestMatchCapture, QuestMatchResult,
} from '../config/quests';
import { calendarAt } from './quest-calendar';
import {
  DAILY_SLOTS, QUEST_CATALOGUE, QUEST_EVENT_MIN_MS, QUEST_EVENT_VERSION, QUEST_RUN_VERSION, WEEKLY_SLOTS, customQuestModifier, dailyBonus, eventFitsWeek, isRunQuest, questClaimable, questTier, type QuestDefinition,
} from './quest-catalogue';
import { questIncrement } from './quest-progress';

function randomFor(seed: string): () => number {
  let value = 2166136261;
  for (const c of seed) {
    value = Math.imul(value ^ c.charCodeAt(0), 16777619) >>> 0;
  }
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function period(kind: 'daily' | 'weekly', key: string, input: QuestActivation, remaining: number, today?: QuestPeriod, weekEnd = Infinity): QuestPeriod {
  // #1586: a weekly board drawn with an event is version 2, with its own seed; W15 names that event, while it runs at `now`
  // and at least QUEST_EVENT_MIN_MS remain before the earlier of event end and week end.
  const event = kind === 'weekly' && input.event && input.event.startsAt <= input.now
    && Math.min(input.event.endsAt, weekEnd) - input.now >= QUEST_EVENT_MIN_MS
    && eventFitsWeek(input.event.weekId, key) ? input.event : null;
  const version = event ? QUEST_EVENT_VERSION : 1;
  const rng = randomFor(`${input.profileId}:${kind}:${key}:${version}`);
  const pick = <T>(values: readonly T[]): T => values[Math.floor(rng() * values.length)]!;
  const inventory: QuestInventory = {
    colors: [...new Set(input.inventory.colors)].sort(),
    // A wear quest names the base item (#2490): one candidate per owned item, whatever colours of it are owned.
    items: [...new Set(input.inventory.items.map(baseItemId))].sort(),
    balls: [...new Set(input.inventory.balls)].sort(),
  };
  const quests: QuestInstance[] = [];
  for (const slot of kind === 'daily' ? DAILY_SLOTS : WEEKLY_SLOTS) {
    const tier = questTier(slot);
    const family = tier === 'B'
      ? (rng() < 0.8 ? 'ordinary' : 'custom')
      : tier === 'R' ? (rng() < 0.75 ? 'ordinary' : 'custom') : 'ordinary';
    // One quest per type in a period, and one about the Bonus Run (#3100); when the drawn family has nothing left, the other family fills the slot.
    const allowed = QUEST_CATALOGUE.filter(d =>
      d.slot === tier && (d.restriction === 'run' ? !quests.some(q => isRunQuest(q.typeId)) : d.since <= version) && !quests.some(q => q.typeId === d.id)
      && !(d.id === 'W01' && remaining < 3)
      && !(d.id === 'D05' && !inventory.colors.length)
      && !(d.id === 'D06' && !inventory.items.length)
      && !(d.id === 'D07' && !inventory.balls.length)
      && !(d.id === 'W02' && inventory.colors.length < 2));
    let candidates = allowed.filter(d => d.family === family);
    if (!candidates.length) candidates = allowed;
    if (tier === 'V' && today) {
      const metric = QUEST_CATALOGUE.find(d => d.id === today.quests.find(q => q.slot === 'C')?.typeId)?.metric;
      const diverse = candidates.filter(d => d.metric !== metric);
      if (diverse.length) candidates = diverse;
    }
    const def: QuestDefinition = pick(candidates);
    let targets = def.targets.filter(t => def.id !== 'W01' || t <= remaining);
    if (def.id === 'W02') targets = targets.filter(t => t <= inventory.colors.length);
    const target = pick(targets);
    const gold = def.gold;
    const params: QuestInstance['params'] = {};
    if (def.id === 'D04') params.botLevel = pick([0, 1, 2]);
    if (def.id === 'D05') params.color = pick(inventory.colors);
    if (def.id === 'D06') params.item = pick(inventory.items);
    if (def.id === 'D07') params.ball = pick(inventory.balls);
    if (def.id === 'W15' && event) {
      params.eventWeek = event.weekId;
      params.eventId = event.eventId;
    }
    if (def.family === 'custom') {
      const [rule, value] = customQuestModifier(def.id)!;
      params.rule = rule;
      params.value = value;
    }
    quests.push({
      id: `${input.profileId}:${kind}:${key}:${slot}`,
      typeId: def.id,
      slot,
      target,
      gold,
      progress: 0,
      distinct: [],
      params,
    });
  }
  return { key, kind, catalogueVersion: quests.some(q => isRunQuest(q.typeId)) ? QUEST_RUN_VERSION : version, quests };
}

/**
 * How the reducers pay a finished quest. The client sets `claim` (#1408): a finished quest only moves to its target and waits for
 * `claimQuest`. Without it a finished quest pays at completion, as the server's shadow ledger still books it.
 */
export interface QuestPayOptions { claim?: boolean }

function credit(q: QuestInstance, opts: QuestPayOptions): number {
  if (opts.claim || q.progress < q.target || q.receipt) return 0;
  q.receipt = `quest:${q.id}`;
  return q.gold;
}

/** No writes or clocks: persist the returned state and gold atomically with stats. */
export function activateQuests(previous: QuestState | undefined, input: QuestActivation, opts: QuestPayOptions = {}): QuestReduction {
  const calendar = calendarAt(input.now, previous?.zone ?? input.zone);
  const retained = new Set(input.inFlightInstanceIds ?? []);
  const archived = (previous?.archived ?? []).filter(p => p.quests.some(q => retained.has(q.id)));
  let daily = previous?.daily;
  let weekly = previous?.weekly;
  const stale = (key: string, today: string) => key < today || (!!input.ownClock && key > today);
  if (!daily || stale(daily.key, calendar.day)) {
    if (daily?.quests.some(q => retained.has(q.id))) archived.push(daily);
    daily = period('daily', calendar.day, input, calendar.remainingDates);
  }
  // An empty weekly list (a dropped old week) is redrawn under its stored key; only `ownClock` moves a key backward.
  if (!weekly || stale(weekly.key, calendar.week) || !weekly.quests.length) {
    if (weekly?.quests.some(q => retained.has(q.id))) archived.push(weekly);
    weekly = period('weekly', weekly && !stale(weekly.key, calendar.week) ? weekly.key : calendar.week, input, calendar.remainingDates, daily, calendar.nextWeekly);
  }
  const state: QuestState = {
    schemaVersion: 1,
    settlementSequence: previous?.settlementSequence ?? 0,
    zone: previous?.zone ?? input.zone,
    daily: copyPeriod(daily),
    weekly: copyPeriod(weekly),
    archived: archived
      .filter((p, i, all) => all.findIndex(other => other.kind === p.kind) === i)
      .map(copyPeriod),
  };
  for (const p of [state.daily, state.weekly]) {
    for (const q of p.quests) {
      // Ownership changes never reroll a saved goal; only catalogue removal can repair it.
      const removed = (q.typeId === 'D05' && !COLOR_NAMES.some(color => color === q.params.color))
        || (q.typeId === 'D06' && !itemById(q.params.item ?? ''))
        || (q.typeId === 'D07' && !ballById(q.params.ball ?? ''));
      if (removed) {
        q.typeId = 'D08';
        q.params = {};
        q.goalUpdated = true;
      }
    }
  }
  let gold = 0;
  // A backward clock never supplies a visit to a past or future assignment.
  if (input.intentional !== false && calendar.week === weekly.key && calendar.day >= daily.key) {
    for (const q of state.weekly.quests) {
      if (q.typeId === 'W01' && !q.receipt && q.progress < q.target && !q.distinct.includes(calendar.day)) {
        q.distinct = [...q.distinct, calendar.day].sort().slice(0, 7);
        q.progress = Math.min(q.target, q.distinct.length);
        gold += credit(q, opts);
      }
    }
  }
  return { state, gold };
}

function copyPeriod(p: QuestPeriod): QuestPeriod {
  return {
    ...p,
    quests: p.quests.map(q => ({ ...q, params: { ...q.params }, distinct: [...q.distinct] })),
  };
}

export function captureQuestMatch(state: QuestState, input: QuestCaptureInput): QuestMatchCapture {
  if (!Number.isSafeInteger(state.settlementSequence)
    || state.settlementSequence < 0
    || state.settlementSequence >= Number.MAX_SAFE_INTEGER) {
    throw new RangeError('Quest settlement sequence exhausted');
  }
  return {
    ...input,
    sequence: state.settlementSequence + 1,
    rules: { ...input.rules, custom: { ...input.rules.custom } },
    loadout: { ...input.loadout, items: [...input.loadout.items] },
    ...(input.event ? { event: { ...input.event } } : {}),
    instanceIds: [...state.daily.quests, ...state.weekly.quests].map(q => q.id),
  };
}

/**
 * The claim button (#1408): pays a finished quest of the current daily or weekly period, or today's bonus (#3256), once, setting its receipt. `now` decides the
 * period, so a press after the reset pays nothing, also for a quest a match finished across the reset (kept in `archived`).
 */
export function claimQuest(previous: QuestState, instanceId: string, now: number): QuestReduction {
  const calendar = calendarAt(now, previous.zone);
  const current = [
    ...(previous.daily.key === calendar.day ? previous.daily.quests : []),
    ...(previous.weekly.key === calendar.week ? previous.weekly.quests : []),
  ];
  const bonus = previous.daily.key === calendar.day ? dailyBonus(previous.daily) : null;
  if (bonus?.id === instanceId) {
    if (!bonus.claimable) return { state: previous, gold: 0 };
    const daily = { ...copyPeriod(previous.daily), bonus: `quest:${bonus.id}` };
    return { state: { ...previous, daily, weekly: copyPeriod(previous.weekly), archived: previous.archived.map(copyPeriod) }, gold: bonus.gold };
  }
  const q = current.find(quest => quest.id === instanceId);
  // A W15 quest ends with its event (#1586), which can be before its period does.
  if (!q || !questClaimable(q, now)) return { state: previous, gold: 0 };
  const state: QuestState = { ...previous, daily: copyPeriod(previous.daily), weekly: copyPeriod(previous.weekly), archived: previous.archived.map(copyPeriod) };
  const paid = [...state.daily.quests, ...state.weekly.quests].find(quest => quest.id === instanceId)!;
  paid.receipt = `quest:${paid.id}`;
  return { state, gold: paid.gold };
}

export function settleQuestMatch(previous: QuestState, capture: QuestMatchCapture, result: QuestMatchResult, opts: QuestPayOptions = {}): QuestReduction {
  if (!Number.isSafeInteger(capture.sequence) || capture.sequence <= previous.settlementSequence) {
    return { state: previous, gold: 0 };
  }
  const state: QuestState = {
    ...previous,
    daily: copyPeriod(previous.daily),
    weekly: copyPeriod(previous.weekly),
    archived: previous.archived.map(copyPeriod),
  };
  let gold = 0;
  if ((result.endKind !== 'normal' && result.endKind !== 'giveup') || result.replay || capture.rules.mode === 'bots') {
    state.settlementSequence = capture.sequence;
    return { state, gold };
  }
  for (const p of [state.daily, state.weekly, ...state.archived]) {
    for (const q of p.quests) {
      // A finished quest stays at its target, paid or waiting for its claim.
      if (!capture.instanceIds.includes(q.id) || q.receipt || q.progress >= q.target) continue;
      const increment = questIncrement(q, capture, result);
      if (typeof increment === 'string') {
        if (!q.distinct.includes(increment)) q.distinct.push(increment);
        q.distinct = q.distinct.slice(0, q.target);
        q.progress = Math.min(q.target, q.distinct.length);
      } else {
        q.progress = Math.min(q.target, q.progress + Math.max(0, increment));
      }
      gold += credit(q, opts);
    }
  }
  state.settlementSequence = capture.sequence;
  return { state, gold };
}
