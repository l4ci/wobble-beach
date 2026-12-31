import { PUSH_DEFAULTS, PUSH_REMINDERS, PUSH_SWITCHES, defaultPushSettings, type PushReminder, type PushSettings, type PushSubscriptionWrite } from '@wobble/shared';

/** Devices one account may keep; a further one replaces the device unused the longest. */
export const PUSH_SUBSCRIPTIONS_MAX = 10;

export interface PushRow {
  accountId: string; sessionHash: string; endpoint: string; p256dh: string; auth: string;
  lang: string; timeZone: string; settings: PushSettings; createdAt: number; usedAt: number;
}

/** A device with a reminder switch on. `reminded`: the last occasion it was told of, per reminder. */
export interface ReminderRow extends PushRow { reminded: Partial<Record<PushReminder, string>> }

export interface PushStore {
  /**
   * Saves or updates the subscription at `write.endpoint`. Without `write.settings` the choices of the same account stay; a new
   * device, or one that another account held, starts with the defaults. `no-account`: the account is gone.
   */
  save(accountId: string, sessionHash: string, write: PushSubscriptionWrite, now: number): Promise<PushSettings | 'no-account'>;
  list(accountId: string): Promise<PushRow[]>;
  /** `sessionHash`: only while the row still belongs to that session. */
  remove(accountId: string, endpoint: string, sessionHash?: string): Promise<void>;
  /** A sign-in replaced `from`: its rows of the same account move to `to`, those of another account are deleted. */
  replaceSession(from: string, accountId: string, to: string): Promise<void>;
  /** Of `accounts` those with a device that takes messages and has the type 'invite' on; one read for all of them. */
  invitable(accounts: readonly string[]): Promise<Set<string>>;
  /**
   * Devices that take messages, have a reminder switch on and got no reminder since `before`: up to `limit`, by address,
   * after the address `after`.
   */
  reminderDue(after: string, before: number, limit: number): Promise<ReminderRow[]>;
  /**
   * Marks a reminder as sent, before it is sent: true for exactly one caller, and only while the device still takes this
   * type and got no reminder since `before`.
   */
  claimReminder(endpoint: string, type: PushReminder, occasion: string, now: number, before: number): Promise<boolean>;
  /** The session signed out. */
  removeBySession(sessionHash: string): Promise<void>;
  /** Sign out other devices: every subscription of the account that another session saved. */
  removeOtherSessions(accountId: string, keptSession: string): Promise<void>;
  /** The push service says that the address does not work any more. */
  drop(endpoint: string): Promise<void>;
  /** A message reached the push service. */
  touch(endpoint: string, now: number): Promise<void>;
  deleteAllForAccount(accountId: string): Promise<void>;
}

/** Stored switches as settings: an absent one has the default of its type. */
export const readSwitches = (stored: Readonly<Record<string, unknown>>): PushSettings['types'] =>
  Object.fromEntries(PUSH_SWITCHES.map(k => [k, typeof stored[k] === 'boolean' ? stored[k] : PUSH_DEFAULTS[k]])) as PushSettings['types'];

export function memoryPushStore(accountExists: (accountId: string) => boolean = () => true): PushStore {
  const rows = new Map<string, PushRow>();
  /** Kept per address, so a new save of the device keeps them. */
  const marks = new Map<string, { at: number; reminded: ReminderRow['reminded'] }>();
  const open = (r: PushRow, before: number): boolean => r.settings.enabled && (marks.get(r.endpoint)?.at ?? -Infinity) < before;
  const of = (accountId: string): PushRow[] => [...rows.values()].filter(r => r.accountId === accountId);
  const removeIf = (match: (r: PushRow) => boolean): Promise<void> => { for (const r of [...rows.values()]) if (match(r)) { rows.delete(r.endpoint); marks.delete(r.endpoint); } return Promise.resolve(); };
  const copy = (r: PushRow): PushRow => structuredClone(r);
  return {
    save(accountId, sessionHash, { endpoint, p256dh, auth, lang, timeZone, settings }, now) {
      if (!accountExists(accountId)) return Promise.resolve('no-account');
      const old = rows.get(endpoint), mine = old?.accountId === accountId ? old : undefined;
      const row: PushRow = { accountId, sessionHash, endpoint, p256dh, auth, lang, timeZone, settings: structuredClone(settings ?? mine?.settings ?? defaultPushSettings()), createdAt: mine?.createdAt ?? now, usedAt: now };
      rows.set(endpoint, row);
      for (const extra of of(accountId).filter(r => r !== row).sort((a, b) => b.usedAt - a.usedAt).slice(PUSH_SUBSCRIPTIONS_MAX - 1)) { rows.delete(extra.endpoint); marks.delete(extra.endpoint); }
      return Promise.resolve(structuredClone(row.settings));
    },
    list: accountId => Promise.resolve(of(accountId).map(copy)),
    remove: (accountId, endpoint, sessionHash) => removeIf(r => r.accountId === accountId && r.endpoint === endpoint && (sessionHash === undefined || r.sessionHash === sessionHash)),
    replaceSession(from, accountId, to) {
      for (const r of rows.values()) if (r.sessionHash === from && r.accountId === accountId) r.sessionHash = to;
      return removeIf(r => r.sessionHash === from && r.accountId !== accountId);
    },
    invitable(accounts) {
      const wanted = new Set(accounts);
      return Promise.resolve(new Set([...rows.values()].filter(r => wanted.has(r.accountId) && r.settings.enabled && r.settings.types.invite).map(r => r.accountId)));
    },
    reminderDue: (after, before, limit) => Promise.resolve([...rows.values()]
      .filter(r => r.endpoint > after && open(r, before) && PUSH_REMINDERS.some(type => r.settings.types[type]))
      .sort((a, b) => a.endpoint < b.endpoint ? -1 : 1).slice(0, limit)
      .map(r => ({ ...copy(r), reminded: { ...marks.get(r.endpoint)?.reminded } }))),
    claimReminder(endpoint, type, occasion, now, before) {
      const r = rows.get(endpoint);
      if (!r || !open(r, before) || !r.settings.types[type]) return Promise.resolve(false);
      marks.set(endpoint, { at: now, reminded: { ...marks.get(endpoint)?.reminded, [type]: occasion } });
      return Promise.resolve(true);
    },
    removeBySession: sessionHash => removeIf(r => r.sessionHash === sessionHash),
    removeOtherSessions: (accountId, keptSession) => removeIf(r => r.accountId === accountId && r.sessionHash !== keptSession),
    drop: endpoint => removeIf(r => r.endpoint === endpoint),
    touch(endpoint, now) { const r = rows.get(endpoint); if (r) r.usedAt = now; return Promise.resolve(); },
    deleteAllForAccount: accountId => removeIf(r => r.accountId === accountId),
  };
}
