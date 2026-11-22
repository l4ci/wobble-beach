import { ROUTES, boardName, type BoardEntry, type BoardEntryWrite } from '@wobble/shared/protocol';
import type { AccountSession } from '../ui/contracts/account';
import type { BoardView } from '../ui/contracts/board';
import type { Profile } from '../config/types';
import { requestDeadline } from './request-deadline';

export interface BoardEntryDeps {
  origin: string; fetch: typeof fetch;
  deviceToken(): string | null;
  session(): AccountSession | null;
  /** The account the local collection belongs to (`accountCloud.view.scope`); the entry is only published once it is the signed-in account. */
  scope(): string | null;
  profiles(): readonly Profile[];
  active(): Profile | null;
  changed(): void;
}
export interface BoardEntryService {
  view(): BoardView;
  sync(): Promise<void>;
  setHidden(hidden: boolean): Promise<void>;
  choose(profileId: string): Promise<void>;
  /** Resets everything on an identity change. */
  connect(session: AccountSession | null): void;
}
class BoardRequestError extends Error {
  constructor(readonly status: number) { super(`board request ${status}`); }
}

/**
 * The account's public leaderboard entry: reads it once per session, publishes the board profile (the chosen one,
 * else the active one) when it differs from what the server confirmed, and owns the "Hide me" write.
 * `hidden` comes from server replies only; a publish never carries it.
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
  const bodyOf = (profile: Profile, chosen: boolean): BoardEntryWrite => ({ profileId: profile.id, name: profile.name, country: profile.country, chosen });
  const sameAsConfirmed = (b: BoardEntryWrite): boolean => !!confirmed && confirmed.profileId === b.profileId && confirmed.name === (boardName(b.name) ?? b.name) && confirmed.country === b.country && confirmed.chosen === b.chosen;

  async function call(route: { method: string; path: string }, body?: unknown): Promise<BoardEntry> {
    const device = deps.deviceToken(), identity = deps.session();
    if (!device || !identity) throw new Error('no account device');
    const reply = await requestDeadline(async signal => {
      const res = await deps.fetch(`${deps.origin}${route.path}`, {
        method: route.method, credentials: 'same-origin', cache: 'no-store', signal,
        headers: { Authorization: `Bearer ${device}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(route.method !== 'GET' ? { 'X-CSRF-Token': identity.csrfToken } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!res.ok) throw new BoardRequestError(res.status);
      return await res.json() as unknown;
    }, 15_000);
    if (!ROUTES.boardEntryRead.res(reply)) throw new Error('invalid board entry');
    return reply;
  }

  async function publish(body: BoardEntryWrite, gen: number): Promise<void> {
    const key = JSON.stringify(body);
    if (key === refused) return;
    try {
      const entry = await call(ROUTES.boardEntryWrite, body);
      if (gen !== generation) return;
      confirmed = entry; status = 'ready';
    } catch (e) {
      if (gen !== generation) return;
      if (e instanceof BoardRequestError && e.status === 400) { refused = key; status = 'ready'; } else status = 'error';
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

  async function write(route: typeof ROUTES.boardEntryWrite | typeof ROUTES.boardEntryHidden, body: unknown): Promise<void> {
    if (!active()) throw new Error('board entry off');
    const gen = generation;
    saving++; deps.changed();
    try {
      const entry = await call(route, body);
      if (gen !== generation) return;
      confirmed = entry; status = 'ready';
    } finally { if (gen === generation) { saving--; deps.changed(); } }
  }

  return {
    view: () => {
      if (!active()) return { status: 'off', hidden: false, boardProfileId: null, saving: false };
      return { status, hidden: confirmed?.hidden ?? false, boardProfileId: target()?.profile.id ?? null, saving: saving > 0 };
    },
    sync() {
      if (running) { again = true; return running; }
      running = serial(loop);
      return running;
    },
    setHidden: hidden => serial(() => write(ROUTES.boardEntryHidden, { hidden })),
    async choose(profileId) {
      const profile = deps.profiles().find(p => p.id === profileId);
      if (!profile) return;
      await serial(async () => {
        if (!confirmed) await pass();   // the first read must precede a write so `hidden` is known
        await write(ROUTES.boardEntryWrite, bodyOf(profile, true));
      });
    },
    connect(session) {
      generation++; connected = session?.accountId ?? null;
      confirmed = null; status = 'loading'; refused = null; saving = 0; again = false;
      deps.changed();
    },
  };
}
