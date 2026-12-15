import { ROUTES, boardName, isBoardCountryLocked, isPublicId, type BoardEntry, type BoardEntryWrite, type BoardVisibility, visibilityOf } from '@wobble/shared/protocol';
import type { AccountSession } from '../ui/contracts/account';
import type { BoardCountryLockedRejection, BoardView } from '../ui/contracts/board';
import type { Profile } from '../config/types';
import { profileLook } from '../profile/model';
import type { AccountReply, AccountRequests } from './account-request';

export interface BoardEntryDeps {
  /** Sends the entry routes with the account's session and device secret; null without an account API (no session either). */
  api: AccountRequests | null;
  session(): AccountSession | null;
  /** The account the local collection belongs to (`accountCloud.view.scope`); the entry is only published once it is the signed-in account. */
  scope(): string | null;
  profiles(): readonly Profile[];
  active(): Profile | null;
  changed(): void;
  /** The background publish of a profile switch was refused as a locked country change (#1699): the host names the date (a toast). `choose` rejects instead. */
  countryLocked?(countryChangeAt: number): void;
}
export interface BoardEntryService {
  view(): BoardView;
  sync(): Promise<void>;
  setVisibility(visibility: BoardVisibility): Promise<void>;
  choose(profileId: string): Promise<void>;
  /** Resets everything on an identity change. */
  connect(session: AccountSession | null): void;
  /** The account's public profile id (#2365) while `profileId` is the confirmed board profile; else null. */
  publicIdOf(profileId: string): string | null;
  /** The server confirmed a published entry for the account: one with a name (the presence pass needs one, #2327). An account
   * that never published reads the empty entry, whose name is null. */
  published(): boolean;
}
class BoardRequestError extends Error {
  constructor(readonly status: number) { super(`board request ${status}`); }
}
/** The server refused a country change inside the lock (409 `country-locked`, #1699); nothing of the write was kept. */
class BoardCountryLockedError extends Error implements BoardCountryLockedRejection {
  constructor(readonly countryChangeAt: number) { super('board country locked'); }
}

/**
 * The account's public leaderboard entry: reads it once per session, publishes the board profile (the chosen one,
 * else the active one) when it differs from what the server confirmed, and owns the visibility write (#2325 T3).
 * The visibility comes from server replies only; a publish never carries it.
 */
export function createBoardEntry(deps: BoardEntryDeps): BoardEntryService {
  let connected: string | null = null;
  let generation = 0;
  let confirmed: BoardEntry | null = null;
  let status: 'loading' | 'ready' | 'error' = 'loading';
  let refused: string | null = null;
  let saving = 0;
  let tail: Promise<unknown> = Promise.resolve();
  let running: Promise<void> | null = null, again = false;
  /**
   * The look of the last publish the server accepted (#2325 T2). The reply echoes the look as stored, which lacks the items
   * the server does not count as owned; such a look is not sent again while it stays the same.
   */
  let publishedLook: string | null = null;

  const active = (): boolean => { const s = deps.session(); return !!s && s.accountId === connected && deps.scope() === s.accountId; };
  const serial = <T>(work: () => Promise<T>): Promise<T> => { const r = tail.then(work); tail = r.catch(() => {}); return r; };

  /** The profile the board shows: the chosen one while it exists, else the active one. */
  function target(): { profile: Profile; chosen: boolean } | null {
    if (confirmed?.chosen && confirmed.profileId) {
      const p = deps.profiles().find(q => q.id === confirmed!.profileId);
      if (p) return { profile: p, chosen: true };
    }
    const a = deps.active();
    return a ? { profile: a, chosen: false } : null;
  }
  /** What the profile wears; the server drops what the account does not own. */
  const bodyOf = (profile: Profile, chosen: boolean): BoardEntryWrite => ({ profileId: profile.id, name: profile.name, country: profile.country, chosen, look: profileLook(profile) });
  const lookKey = (b: BoardEntryWrite): string => JSON.stringify(b.look ?? null);
  const sameAsConfirmed = (b: BoardEntryWrite): boolean => !!confirmed && confirmed.profileId === b.profileId && confirmed.name === (boardName(b.name) ?? b.name) && confirmed.country === b.country && confirmed.chosen === b.chosen
    && (JSON.stringify(confirmed.look ?? null) === lookKey(b) || publishedLook === lookKey(b));

  async function call(route: { method: string; path: string }, body?: unknown): Promise<BoardEntry> {
    // Without an account API there is no session, which the adapter would answer `signed-out` as well.
    const r: AccountReply = deps.api ? await deps.api.send(route, { body, errorBody: route === ROUTES.boardEntryWrite }) : { kind: 'signed-out' };
    if (r.kind === 'signed-out') throw new Error('no account device');
    if (r.kind === 'failed' && r.status === 409 && isBoardCountryLocked(r.body)) throw new BoardCountryLockedError(r.body.countryChangeAt);
    if (r.kind !== 'ok') throw new BoardRequestError(r.status);
    if (!ROUTES.boardEntryRead.res(r.body)) throw new Error('invalid board entry');
    return r.body;
  }

  /** The refusal names the end of the lock; the confirmed entry stays as the server holds it. */
  const locked = (e: BoardCountryLockedError): void => { if (confirmed) confirmed = { ...confirmed, countryChangeAt: e.countryChangeAt }; };

  async function publish(body: BoardEntryWrite, gen: number): Promise<void> {
    const key = JSON.stringify(body);
    if (key === refused) return;
    try {
      const entry = await call(ROUTES.boardEntryWrite, body);
      if (gen !== generation) return;
      confirmed = entry; status = 'ready'; publishedLook = lookKey(body);
    } catch (e) {
      if (gen !== generation) return;
      // A locked country change keeps the confirmed entry and is not resent: the view shows the date instead (#1699).
      if (e instanceof BoardCountryLockedError) { locked(e); refused = key; status = 'ready'; deps.countryLocked?.(e.countryChangeAt); }
      else if (e instanceof BoardRequestError && e.status === 400) { refused = key; status = 'ready'; } else status = 'error';
    }
    deps.changed();
  }

  async function pass(): Promise<void> {
    if (!active()) return;
    const gen = generation;
    if (!confirmed) {
      status = 'loading'; deps.changed();
      try { const entry = await call(ROUTES.boardEntryRead); if (gen !== generation) return; confirmed = entry; status = 'ready'; }
      catch { if (gen !== generation) return; status = 'error'; deps.changed(); return; }
      deps.changed();
    }
    const t = target();
    if (!t) return;
    const body = bodyOf(t.profile, t.chosen);
    if (!sameAsConfirmed(body)) await publish(body, gen);
  }
  async function loop(): Promise<void> {
    try { do { again = false; await pass(); } while (again); }
    finally { running = null; }
  }

  async function write(route: typeof ROUTES.boardEntryWrite | typeof ROUTES.boardEntryVisibility, body: unknown): Promise<void> {
    if (!active()) throw new Error('board entry off');
    const gen = generation;
    saving++; deps.changed();
    try {
      const entry = await call(route, body);
      if (gen !== generation) return;
      confirmed = entry; status = 'ready';
      if (route === ROUTES.boardEntryWrite) publishedLook = lookKey(body as BoardEntryWrite);
    } catch (e) {
      if (gen === generation && e instanceof BoardCountryLockedError) locked(e);
      throw e;
    } finally { if (gen === generation) { saving--; deps.changed(); } }
  }

  return {
    view: () => {
      if (!active()) return { status: 'off', visibility: 'public', boardProfileId: null, saving: false, countryChangeAt: null };
      return { status, visibility: confirmed ? visibilityOf(confirmed) : 'public', boardProfileId: target()?.profile.id ?? null, saving: saving > 0, countryChangeAt: confirmed?.countryChangeAt ?? null };
    },
    sync() {
      if (running) { again = true; return running; }
      running = serial(loop);
      return running;
    },
    setVisibility: visibility => serial(() => write(ROUTES.boardEntryVisibility, { visibility })),
    async choose(profileId) {
      const profile = deps.profiles().find(p => p.id === profileId);
      if (!profile) return;
      await serial(async () => {
        if (!confirmed) await pass();   // the first read must precede a write so the visibility is known
        await write(ROUTES.boardEntryWrite, bodyOf(profile, true));
      });
    },
    published: () => confirmed !== null && confirmed.name !== null,
    publicIdOf: profileId => (confirmed?.profileId === profileId && isPublicId(confirmed.publicId) ? confirmed.publicId : null),
    connect(session) {
      generation++; connected = session?.accountId ?? null;
      confirmed = null; status = 'loading'; refused = null; saving = 0; again = false; publishedLook = null;
      deps.changed();
    },
  };
}
