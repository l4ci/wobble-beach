import { NEWS, activeSeasons, calendarAt, questClaimable, questEnded, type QuestState } from '@wobble/shared/match';
import { FALLBACK_LANG, isCompleteLang } from '@wobble/shared/languages';
import { PLAYTEST_ROUND, type PushPlace, type PushReminder } from '@wobble/shared/protocol';
import { PUSH_QUIET_FROM, localSeconds, type Push, type PushNote } from './push';
import { SEASON_NAMES } from './push-season-names';
import type { PushStore, ReminderRow } from './push-store';

/**
 * Reminders (#3211). They go out from this local hour until the quiet hours start, so none is ever due at night: one that
 * cannot go out in the window is tried again on the next day.
 */
export const REMINDER_FROM = 17;
/**
 * At most one reminder per device in this time. Two windows on following days are at least 18 hours apart (with the clock change
 * in spring), and the window itself is 5 hours long, so this is one a day.
 */
export const REMINDER_GAP_MS = 18 * 3_600_000;
/** A season, version or playtest is new for this many days, its first one included. */
export const REMINDER_NEW_DAYS = 3;
export const REMINDER_BATCH = 200, REMINDER_EVERY_MS = 10 * 60_000;
const DAY_MS = 86_400_000;

export interface ReminderDeps {
  store: PushStore;
  push: Pick<Push, 'remind'>;
  quests(accountIds: readonly string[]): Promise<{ accountId: string; state: QuestState }[]>;
  now(): number;
  /** The server offers the playtest; without it nobody may see it. */
  playtest: boolean;
}

/** The calendar day in `timeZone`; an unknown zone counts as UTC. */
function localDay(now: number, timeZone: string): string {
  try { return calendarAt(now, timeZone).day; } catch { return calendarAt(now, 'UTC').day; }
}
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
const dayBefore = (day: string, days: number): string => new Date(Date.parse(day) - days * DAY_MS).toISOString().slice(0, 10);
const seasonsOn = (day: string): ReturnType<typeof activeSeasons> => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return activeSeasons(y, m, d);
};

/** Daily quests end tonight, weekly ones on the last day of their week. */
const endsToday = (s: QuestState, now: number) => {
  const today = calendarAt(now, s.zone);
  return [...(s.daily.key === today.day ? s.daily.quests : []), ...(s.weekly.key === today.week && today.remainingDates === 1 ? s.weekly.quests : [])];
};
/** Started, not finished, and only a quarter of the goal (at least one step) is missing. */
export function almostDoneQuest(s: QuestState, now: number): { gold: number } | undefined {
  return endsToday(s, now).find(q => !q.receipt && q.progress > 0 && q.progress < q.target && !questClaimable(q, now) && !questEnded(q, now)
    && q.target - q.progress <= Math.max(1, Math.floor(q.target / 4)));
}

interface Due { type: PushReminder; occasion: string; note: PushNote }

/**
 * The one reminder this device gets now, or null. A playtest, season or version goes first: it is rare, and the quest reminder
 * can come again the next day.
 */
export function reminderFor(row: ReminderRow, quests: readonly QuestState[], now: number, playtest: boolean): Due | null {
  const { types } = row.settings, today = localDay(now, row.timeZone);
  const isNew = (since: string): boolean => { const age = daysBetween(since, today); return age >= 0 && age < REMINDER_NEW_DAYS; };
  const due = (type: PushReminder, occasion: string, to: PushPlace, name?: string): Due => ({ type, occasion, note: { type, path: `/#push=${to}`, ...(name ? { name } : {}) } });

  if (types.playtest && playtest && isNew(PLAYTEST_ROUND.since) && row.reminded.playtest !== PLAYTEST_ROUND.id) return due('playtest', PLAYTEST_ROUND.id, 'playtest');

  if (types.season) {
    // The latest start among the seasons of today; one that ran before the new days is not a start.
    let best: { id: string; since: string } | undefined;
    for (const id of seasonsOn(today)) {
      let days = 0;
      while (days < REMINDER_NEW_DAYS && seasonsOn(dayBefore(today, days + 1)).includes(id)) days++;
      const since = dayBefore(today, days);
      if (days < REMINDER_NEW_DAYS && (!best || since > best.since)) best = { id, since };
    }
    // Only a later start than the one told before: two new seasons never take turns.
    if (best && best.since > (row.reminded.season?.slice(0, 10) ?? '')) return due('season', `${best.since}:${best.id}`, 'season', SEASON_NAMES[best.id]?.[isCompleteLang(row.lang) ? row.lang : FALLBACK_LANG]);
  }

  if (types.news) {
    const post = [...NEWS].reverse().find(e => /^v\d+-\d+-\d+$/.test(e.id));
    if (post && isNew(post.date) && row.reminded.news !== post.id) return due('news', post.id, 'news', post.id.slice(1).replace(/-0$/, '').replaceAll('-', '.'));
  }

  if (types.quests) {
    for (const state of quests) {
      const quest = almostDoneQuest(state, now);
      if (quest) return due('quests', today, 'goals', String(quest.gold));
    }
  }
  return null;
}

/** One run over all devices that are due, in batches. Each reminder is marked as sent before it goes out. */
export async function sendReminders({ store, push, quests, now, playtest }: ReminderDeps): Promise<void> {
  const before = now() - REMINDER_GAP_MS;
  for (let after = ''; ;) {
    const rows = await store.reminderDue(after, before, REMINDER_BATCH);
    const inWindow = rows.filter(row => {
      const t = localSeconds(row.timeZone, now());
      return t >= REMINDER_FROM * 3600 && t < PUSH_QUIET_FROM * 3600;
    });
    const states = new Map<string, QuestState[]>();
    for (const r of await quests([...new Set(inWindow.filter(row => row.settings.types.quests).map(row => row.accountId))])) {
      states.set(r.accountId, [...states.get(r.accountId) ?? [], r.state]);
    }
    await Promise.all(inWindow.map(async row => {
      try {
        const due = reminderFor(row, states.get(row.accountId) ?? [], now(), playtest);
        if (due) await push.remind(row, due.note, () => store.claimReminder(row.endpoint, due.type, due.occasion, now(), before));
      } catch { console.warn(JSON.stringify({ event: 'push-reminder-failed' })); }
    }));
    if (rows.length < REMINDER_BATCH) return;
    after = rows[rows.length - 1]!.endpoint;
  }
}

/** Runs `sendReminders` on a timer, never twice at once. Returns the function that stops it. */
export function startReminders(deps: ReminderDeps, ready: () => boolean): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running || !ready()) return;
    running = true;
    void sendReminders(deps).catch(() => { console.warn(JSON.stringify({ event: 'push-reminders-failed' })); }).finally(() => { running = false; });
  }, REMINDER_EVERY_MS);
  timer.unref();
  return () => { clearInterval(timer); };
}
