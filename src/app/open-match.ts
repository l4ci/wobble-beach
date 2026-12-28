import type { OpenMatchSink } from '../game/open-match';
import { createOpenMatchStore, inspectOpenMatches, resumable, writeOpenMatches, OPEN_MATCH_LIFE_MS, type OpenMatch, type OpenMatchTicket } from '../storage/open-match';
import type { KeyValueStore } from '../storage/kv-repository';
import type { LocalTickets, Taken } from './local-tickets';
import type { OpenMatchView } from '../ui/contracts/open-match';
import type { Session } from '../game/state';

export type { OpenMatchView };

export interface OpenMatchesDeps {
  kv: KeyValueStore;
  /** Wall clock in ms since the epoch. */
  now(): number;
  /**
   * The active profile, whose open match shows; null: none (no entry is kept). An open match is a bot match, where the active profile
   * plays side 0: the mode the menu shows does not choose the owner (#2708).
   */
  session: Pick<Session, 'profile'>;
  /** The profiles of the current collection: the record of any other profile has no owner to continue it. */
  profileIds(): readonly string[];
  /** This tab: a match is continued by one tab at a time. */
  tab: string;
  tickets: Pick<LocalTickets, 'takenOf'>;
  /**
   * The store refused to write the match (#2733), once per refused write. `current` stays true while that refusal is the last word:
   * a later write that succeeds, a newer refusal and the end of the match each make it false.
   */
  notStored(current: () => boolean): void;
}

export interface OpenMatches {
  /** The open match of the shown profile in any state, or null. */
  entry(): OpenMatch | null;
  view(): OpenMatchView | null;
  /** The shown profile's match for this tab to continue; null when there is none or another tab plays it. */
  claim(): OpenMatch | null;
  /** The game's sink: the session writes the match here. */
  sink: OpenMatchSink;
  /** The running match plays without a ticket where one was wanted: it pays nothing (kept for a continue). */
  markUnpaid(): void;
  /** The match is over for good (given up, finished or unusable): the shown profile has none. */
  close(): void;
  /** A deleted profile takes its open match with it. */
  dropProfile(profileId: string): void;
  /**
   * Boot and a replaced collection: drops the records that did not read, the matches this build cannot rebuild and the records of
   * profiles that the collection no longer holds (silently: their owner is gone). Returns how many of the first two, for the
   * notice that says why the match is gone.
   */
  sweep(): { damaged: number; unusable: number };
}

/** The ticket the match started on, as its holder remembers it; a holder that forgot it still lets the match upload, but settles nothing. */
function ticketOf(id: string, taken: Taken | null, startedAt: number): OpenMatchTicket {
  const profiles: [string | null, string | null] = taken ? [taken.profiles[0], taken.profiles[1]] : [null, null];
  return { id, account: taken?.account ?? null, profiles, expiresAt: taken?.expiresAt ?? startedAt + OPEN_MATCH_LIFE_MS, ...(taken?.career ? { career: taken.career } : {}) };
}

export function createOpenMatches(d: OpenMatchesDeps): OpenMatches {
  const store = createOpenMatchStore(d.kv);
  const activeId = (): string | null => d.session.profile?.id ?? null;
  /** The last refused write, until a write succeeds or the match is over. */
  let refusal: symbol | null = null;
  const put = (m: OpenMatch): void => {
    if (store.put(m)) { refusal = null; return; }
    console.warn('The open match was not stored (storage is full)');
    const mine = refusal = Symbol('refused write');
    d.notStored(() => refusal === mine);
  };
  /** The match this tab wrote last. */
  let own: string | null = null;
  /** Another tab continued this tab's match or started one since: this tab, left open, must not replace or remove what is stored now. */
  const passedOn = (id: string | null, m: OpenMatch | null): boolean => id !== null && id === own && !!m?.claim && m.claim.tab !== d.tab;
  const close = (): void => { refusal = null; const id = activeId(); if (id !== null) store.remove(id); };
  const entry = (): OpenMatch | null => {
    const id = activeId(), m = id === null ? null : store.get(id);
    // A match of a Bonus Run past its limit is forgotten, not lost: its run still has the match due and starts it again (#2976).
    if (m?.variant?.kind === 'run' && d.now() >= m.expiresAt) { store.remove(m.profileId); return null; }
    return m;
  };
  return {
    entry,
    view() {
      const m = entry();
      if (!m) return null;
      return { state: d.now() >= m.expiresAt ? 'expired' : 'open', opponent: m.replay.names[1], sets: [...m.replay.sets], score: [...m.replay.score], expiresAt: m.expiresAt, ...(m.variant?.kind === 'run' && { run: m.variant.step }) };
    },
    sink: {
      write(snapshot) {
        const profileId = activeId();
        if (profileId === null) return;
        const prev = store.get(profileId), same = prev !== null && prev.replay.id === snapshot.replay.id;
        if (passedOn(snapshot.replay.id, prev)) return;
        own = snapshot.replay.id;
        const now = Math.trunc(d.now()), startedAt = same ? prev.startedAt : now;
        const ticket = snapshot.ticketId === null ? null : same && prev.ticket ? prev.ticket : ticketOf(snapshot.ticketId, d.tickets.takenOf(snapshot.ticketId), startedAt);
        // The server takes a finished log only before the ticket expires, so that is the limit (not the client start plus a day); no ticket, no server limit.
        const next: OpenMatch = { profileId, startedAt, expiresAt: same ? prev.expiresAt : ticket ? ticket.expiresAt : startedAt + OPEN_MATCH_LIFE_MS, ticket, unpaid: same ? prev.unpaid : false,
          claim: { tab: d.tab, at: now }, variant: snapshot.variant, daytime: snapshot.daytime, weekendFactor: snapshot.weekendFactor, bot: snapshot.bot, replay: snapshot.replay };
        // A refused write (full storage) keeps the older state of this match, which is still a valid earlier state of it.
        put(next);
      },
      clear() { const id = activeId(); if (id === null || !passedOn(own, store.get(id))) close(); },
    },
    claim() { const id = activeId(); return id === null ? null : store.claim(id, d.tab, d.now()); },
    markUnpaid() { const m = entry(); if (m && !m.unpaid) put({ ...m, unpaid: true }); },
    close,
    dropProfile: id => store.remove(id),
    sweep() {
      const { entries, damaged } = inspectOpenMatches(d.kv);
      const owners = new Set(d.profileIds()), owned = entries.filter(m => owners.has(m.profileId)), keep = owned.filter(resumable);
      if (damaged > 0 || keep.length < entries.length) writeOpenMatches(d.kv, keep);
      return { damaged, unusable: owned.filter(m => !keep.includes(m) && m.variant?.kind !== 'run').length };   // a run starts its match again
    },
  };
}
