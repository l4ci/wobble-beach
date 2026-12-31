import { activateQuests, NEWS, type QuestState } from '@wobble/shared/match';
import { defaultPushSettings, type PushPayload, type PushReminder } from '@wobble/shared';
import { COMPLETE_LANGS } from '@wobble/shared/languages';
import { PLAYTEST_ROUND } from '@wobble/shared/protocol';
import { describe, expect, it, vi } from 'vitest';
import { SEASON_NAMES } from '../src/push-season-names';
import { createPush } from '../src/push';
import { almostDoneQuest, reminderFor, sendReminders, startReminders, REMINDER_BATCH, REMINDER_EVERY_MS } from '../src/push-reminders';
import { memoryPushStore, type ReminderRow } from '../src/push-store';
import type { PushSendOptions, PushTarget } from '../src/web-push';

const HOUR = 3_600_000;
/** A day with no new season, version or playtest; 18:00 UTC, a Wednesday. */
const QUIET_DAY = Date.UTC(2027, 1, 24, 18);
const post = [...NEWS].reverse().find(e => /^v\d+-\d+-\d+$/.test(e.id))!;
const at = (day: string, hour = 18): number => Date.parse(`${day}T${String(hour).padStart(2, '0')}:00:00Z`);

/** A quest state of `day` in `zone` whose first daily quest misses `missing` of ten. */
function quests(now: number, zone = 'UTC', missing = 1, over: Partial<QuestState['daily']['quests'][number]> = {}): QuestState {
  const state = activateQuests(undefined, { profileId: 'p', now, zone, inventory: { colors: [], items: [], balls: [] }, intentional: true, inFlightInstanceIds: [], event: null }, { claim: true }).state;
  for (const q of [...state.daily.quests, ...state.weekly.quests]) Object.assign(q, { target: 10, progress: 0 });
  Object.assign(state.daily.quests[0]!, { progress: 10 - missing, gold: 40, ...over });
  return state;
}
const row = (over: Partial<Record<PushReminder, boolean>>, reminded: ReminderRow['reminded'] = {}, timeZone = 'UTC'): ReminderRow => ({
  accountId: 'ann', sessionHash: 's', endpoint: 'e', p256dh: 'k', auth: 'a', lang: 'de', timeZone, createdAt: 1, usedAt: 1, reminded,
  settings: { ...defaultPushSettings(), types: { ...defaultPushSettings().types, ...over } },
});

describe('3211 almost done quests', () => {
  it('counts a started quest with at most a quarter missing, and no finished, claimed or untouched one', () => {
    expect(almostDoneQuest(quests(QUIET_DAY, 'UTC', 2), QUIET_DAY)).toMatchObject({ gold: 40 });
    expect(almostDoneQuest(quests(QUIET_DAY, 'UTC', 3), QUIET_DAY)).toBeUndefined();
    expect(almostDoneQuest(quests(QUIET_DAY, 'UTC', 0), QUIET_DAY)).toBeUndefined();
    expect(almostDoneQuest(quests(QUIET_DAY, 'UTC', 1, { receipt: 'r' }), QUIET_DAY)).toBeUndefined();
    expect(almostDoneQuest(quests(QUIET_DAY, 'UTC', 1, { target: 1, progress: 0 }), QUIET_DAY)).toBeUndefined();
  });
  it('drops yesterday’s quests and takes weekly ones only on the last day of the week', () => {
    const state = quests(QUIET_DAY);
    expect(almostDoneQuest(state, QUIET_DAY + 24 * HOUR)).toBeUndefined();
    const weekly = quests(QUIET_DAY, 'UTC', 9);
    Object.assign(weekly.weekly.quests[0]!, { progress: 9, gold: 90 });
    expect(almostDoneQuest(weekly, QUIET_DAY)).toBeUndefined();
    expect(almostDoneQuest(weekly, at('2027-02-28'))).toMatchObject({ gold: 90 });
  });
});

describe('3211 what a device is reminded of', () => {
  const all = { quests: true, season: true, news: true, playtest: true };
  it('reminds of nothing on a plain day, and of nothing whose switch is off', () => {
    expect(reminderFor(row(all), [], QUIET_DAY, true)).toBeNull();
    expect(reminderFor(row({}), [quests(QUIET_DAY)], QUIET_DAY, true)).toBeNull();
  });
  it('names the gold of an almost done quest and opens the goals', () => {
    expect(reminderFor(row({ quests: true }), [quests(QUIET_DAY)], QUIET_DAY, true))
      .toEqual({ type: 'quests', occasion: '2027-02-24', note: { type: 'quests', name: '40', path: '/#push=goals' } });
  });
  it('tells of a season on its first days, once', () => {
    const due = reminderFor(row({ season: true }), [], at('2027-03-02'), true)!;
    expect(due).toEqual({ type: 'season', occasion: '2027-03-01:spring', note: { type: 'season', name: 'Frühling', path: '/#push=season' } });
    expect(reminderFor(row({ season: true }, { season: due.occasion }), [], at('2027-03-03'), true)).toBeNull();
    expect(reminderFor(row({ season: true }), [], at('2027-03-04'), true)!.occasion).toBe('2027-03-04:stPatrick');
    expect(reminderFor(row({ season: true }, { season: '2027-03-04:stPatrick' }), [], at('2027-03-05'), true)).toBeNull();
  });
  it('tells of the newest version on its first days, once', () => {
    const due = reminderFor(row({ news: true }), [], at(post.date), true)!;
    expect(due.occasion).toBe(post.id);
    expect(due.note.name).toMatch(/^\d+\.\d+(\.\d+)?$/);
    expect(reminderFor(row({ news: true }, { news: post.id }), [], at(post.date), true)).toBeNull();
    expect(reminderFor(row({ news: true }), [], at(post.date) + 3 * 24 * HOUR, true)).toBeNull();
    expect(reminderFor(row({ news: true }), [], at(post.date) - 24 * HOUR, true)).toBeNull();
  });
  it('tells of a new playtest once, and of none on a server without playtest', () => {
    const now = at(PLAYTEST_ROUND.since);
    expect(reminderFor(row({ playtest: true }), [], now, true)).toMatchObject({ occasion: PLAYTEST_ROUND.id, note: { path: '/#push=playtest' } });
    expect(reminderFor(row({ playtest: true }), [], now, false)).toBeNull();
    expect(reminderFor(row({ playtest: true }, { playtest: PLAYTEST_ROUND.id }), [], now, true)).toBeNull();
  });
  it('has a season name in every language, the same as in the wardrobe', async () => {
    for (const lang of COMPLETE_LANGS) {
      const tables = await Promise.all(['cosmetics', 'late-screens'].map(async f => Object.values(await import(`../../../src/i18n/lang/${lang}/${f}.ts`) as Record<string, Record<string, string>>)));
      const text = Object.assign({}, ...tables.flat()) as Record<string, string>;
      for (const [id, names] of Object.entries(SEASON_NAMES)) expect(names[lang], `${lang} ${id}`).toBe(text[`screens.shop.seasonName.${id}`]);
    }
  });
});

function world(start = QUIET_DAY) {
  const clock = { t: start }, state = { watching: false };
  const store = memoryPushStore();
  const sent: { to: string; payload: PushPayload; options: PushSendOptions }[] = [];
  const asked: string[][] = [];
  const make = () => createPush({
    store, now: () => clock.t, presence: { watching: () => state.watching, inMatch: () => false },
    web: { publicKey: 'pub', send: (target: PushTarget, payload, options) => { sent.push({ to: target.endpoint, payload: JSON.parse(payload) as PushPayload, options }); return Promise.resolve('ok'); } },
  });
  let push = make();
  const stored: { accountId: string; state: QuestState }[] = [];
  const device = (name: string, over: Partial<Record<PushReminder, boolean>> = { quests: true }, timeZone = 'UTC', account = 'ann', quiet = true) =>
    store.save(account, 's', { endpoint: name, p256dh: 'k', auth: 'a', lang: 'en', timeZone, settings: { ...row(over).settings, quiet } }, 1);
  const deps = () => ({ store, push, now: () => clock.t, playtest: true, quests: (ids: readonly string[]) => { asked.push([...ids]); return Promise.resolve(stored.filter(s => ids.includes(s.accountId))); } });
  const run = async () => { await sendReminders(deps()); await push.idle(); };
  return { clock, state, store, sent, asked, stored, device, run, deps, restart: () => { push = make(); } };
}

describe('3211 the reminder run', () => {
  it('sends one reminder a day over all types, also after a restart', async () => {
    const w = world(at('2027-03-01', 17));
    await w.device('phone', { quests: true, season: true });
    w.stored.push({ accountId: 'ann', state: quests(w.clock.t) });
    await w.run();
    expect(w.sent.map(s => s.payload)).toEqual([{ type: 'season', title: 'New on the beach: Spring', body: 'New items are in the wardrobe.', url: '/#push=season' }]);
    w.restart(); w.clock.t += 4 * HOUR;
    await w.run();
    expect(w.sent).toHaveLength(1);
    w.clock.t = at('2027-03-02', 17); w.stored[0] = { accountId: 'ann', state: quests(w.clock.t) };
    await w.run();
    expect(w.sent.map(s => s.payload.type)).toEqual(['season', 'quests']);
  });

  it('does not send again when the server stops between the mark and the send', async () => {
    const w = world(); await w.device('phone');
    w.stored.push({ accountId: 'ann', state: quests(w.clock.t) });
    // A push that never gets past the mark: the process ended there.
    await sendReminders({ ...w.deps(), push: { remind: async (_row, _note, claim) => { await claim(); } } });
    w.restart(); await w.run();
    expect(w.sent).toEqual([]);
  });

  it('sends only from 17:00 to the quiet hours of the zone, over midnight too', async () => {
    const w = world();
    // 18:00 UTC: 03:00 in Tokyo, 19:00 in Berlin, 13:00 in New York, 23:00 in Karachi.
    for (const [name, zone] of [['tokyo', 'Asia/Tokyo'], ['berlin', 'Europe/Berlin'], ['ny', 'America/New_York'], ['karachi', 'Asia/Karachi'], ['unknown', 'Nowhere/Else']] as const) {
      await w.device(name, { quests: true }, zone, name, false);
      w.stored.push({ accountId: name, state: quests(w.clock.t, zone === 'Nowhere/Else' ? 'UTC' : zone) });
    }
    await w.run();
    expect(w.sent.map(s => s.to).sort()).toEqual(['berlin', 'unknown']);
    for (const hour of [22, 23, 24, 31, 40]) { w.clock.t = QUIET_DAY + (hour - 18) * HOUR; w.sent.length = 0; await w.device('late', { quests: true }, 'UTC', 'late'); await w.run(); expect(w.sent.filter(s => s.to === 'late')).toEqual([]); }
  });

  it('lets a push service keep a reminder no longer than until the quiet hours', async () => {
    const w = world(Date.UTC(2027, 1, 24, 21, 30)); await w.device('phone', { quests: true }, 'UTC', 'ann', false);
    w.stored.push({ accountId: 'ann', state: quests(w.clock.t) });
    await w.run();
    expect(w.sent[0]!.options).toEqual({ ttl: 1800, urgent: false });
  });

  it('reads no quests without a quests switch, and marks nothing while the game is open', async () => {
    const w = world(at('2027-03-01')); await w.device('phone', { season: true });
    w.state.watching = true; await w.run();
    expect(w.asked).toEqual([[]]);
    expect(w.sent).toEqual([]);
    w.state.watching = false; await w.run();
    expect(w.sent).toHaveLength(1);
  });

  it('walks all devices in batches', async () => {
    const w = world(at('2027-03-01'));
    for (let i = 0; i < REMINDER_BATCH + 1; i++) await w.device(`d${i}`, { season: true }, 'UTC', `a${i}`);
    await w.run();
    expect(w.sent).toHaveLength(REMINDER_BATCH + 1);
    expect(w.asked).toHaveLength(2);
  });

  it('runs on a timer while the server is ready, until it is stopped', async () => {
    vi.useFakeTimers();
    try {
      const w = world(); let ready = false;
      const due = vi.spyOn(w.store, 'reminderDue');
      const stop = startReminders(w.deps(), () => ready);
      await vi.advanceTimersByTimeAsync(REMINDER_EVERY_MS);
      expect(due).not.toHaveBeenCalled();
      ready = true; await vi.advanceTimersByTimeAsync(REMINDER_EVERY_MS);
      expect(due).toHaveBeenCalledTimes(1);
      stop(); await vi.advanceTimersByTimeAsync(REMINDER_EVERY_MS);
      expect(due).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
});
