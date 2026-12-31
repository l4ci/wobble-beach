import { FEEDBACK_TEXT_MAX, isFeedbackReply, isFeedbackState, replaceControlChars, REPLAY_BODY_BYTES, FEEDBACK_ROUTES, type FeedbackMessage, type FeedbackTech } from '@wobble/shared/protocol';
import type { FeedbackAccount, FeedbackDraft, FeedbackOutcome, FeedbackUi } from '../ui/contracts/feedback';
import type { ReplayDoc } from '../storage/replay-codec';
import type { AccountRequests } from './account-request';
import { requestDeadline } from './request-deadline';

/** A replay can be half a megabyte, and a phone's upload slow. */
export const FEEDBACK_SEND_MS = 30_000;
const ASK_MS = 5000;

export interface FeedbackDeps {
  /** The server's address; null in a build without one. */
  origin: string | null;
  fetch(url: string, init?: RequestInit): Promise<Response>;
  /** The account adapter: session alone. */
  api: AccountRequests | null;
  newId(): string;
  /** The browser knows that it has no network. */
  offline(): boolean;
  /** The signed-in account; `session` changes with every new sign-in or read of it. */
  account(): (FeedbackAccount & { readonly session: unknown }) | null;
  refreshAccount(): Promise<void>;
  /** The last finished match on this device. */
  lastReplay(): ReplayDoc | null;
  device(): Omit<FeedbackTech, 'from'>;
  /** A rating arrived at the server. */
  rated(): void;
}
const BROWSERS: readonly (readonly [string, RegExp])[] = [
  ['Edge', /Edg(?:A|iOS)?\/(\d+)/], ['Opera', /OPR\/(\d+)/], ['Samsung Internet', /SamsungBrowser\/(\d+)/], ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
  ['Chrome', /(?:Chrome|CriOS)\/(\d+)/], ['Safari', /Version\/(\d+).*Safari/],
];
/** Browser and system in words. An iPad says it is a Mac; only its touch points tell. */
export function browserName(ua: string, touchPoints = 0): string {
  const found = BROWSERS.flatMap(([name, version]) => { const m = version.exec(ua); return m ? [`${name} ${m[1]}`] : []; })[0] ?? 'Unknown browser';
  const ios = /(?:iPhone|iPad).* OS (\d+)/.exec(ua), android = /Android (\d+)/.exec(ua);
  const system = ios ? `${ua.includes('iPad') ? 'iPadOS' : 'iOS'} ${ios[1]}` : android ? `Android ${android[1]}` : ua.includes('Windows') ? 'Windows' : ua.includes('CrOS') ? 'ChromeOS'
    : ua.includes('Mac OS X') ? (touchPoints > 1 ? 'iPadOS' : 'macOS') : ua.includes('Linux') ? 'Linux' : null;
  return system ? `${found}, ${system}` : found;
}
/** `browser`: the text of `browserName`; `shortSide`: the shorter side of the screen in CSS pixels. */
export const deviceKind = (browser: string, shortSide: number): FeedbackTech['device'] =>
  browser.includes('iPadOS') ? 'tablet' : browser.includes('iOS') ? 'phone' : !browser.includes('Android') ? 'desktop' : shortSide < 600 ? 'phone' : 'tablet';

/** What the server takes: line breaks, but no other control character and no half of a surrogate pair. */
// eslint-disable-next-line no-control-regex
// Lone surrogates go first: a control character between two halves of a pair must not join them.
const strip = (text: string): string => replaceControlChars(text.replace(/\p{Surrogate}/gu, ''), '');
const clean = (text: string): string => strip(strip(text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ')).trim().slice(0, FEEDBACK_TEXT_MAX));   // the cut can split a pair

/** Whether the server takes messages; null without an answer, which says nothing. */
export async function feedbackOpen(d: Pick<FeedbackDeps, 'origin' | 'fetch'>): Promise<boolean | null> {
  if (d.origin === null) return false;
  try {
    return await requestDeadline(async signal => {
      const res = await d.fetch(d.origin + FEEDBACK_ROUTES.feedback.path, { method: 'GET', credentials: 'omit', cache: 'no-store', signal });
      if (res.status === 404) return false;   // a server from before the form
      const state: unknown = res.ok ? await res.json() : null;
      return isFeedbackState(state) ? state.on : null;
    }, ASK_MS);
  } catch { return null; }
}

/** Ratings, feedback and bug reports (#3096). Without an account, a message goes out as a plain request that carries nothing about the player. */
export function createFeedbackService(d: FeedbackDeps): FeedbackUi {
  let closed = d.origin === null;
  /** The session the server refused: it counts as signed out until another one is there. */
  let refused: unknown = null;
  let pending: Promise<FeedbackOutcome> | null = null;
  /** The last message that did not arrive for sure. The server may hold it, so the same content keeps its id. */
  let last: { content: string; id: string; bare: boolean } | null = null;
  const account = (): ReturnType<FeedbackDeps['account']> => { const a = d.account(); return a && a.session !== refused ? a : null; };

  /** Status 0: no answer. The account is checked for each request: a sign-in in another tab must not send it under that name. */
  async function post(message: FeedbackMessage, accountId: string | null): Promise<{ status: number; body: unknown }> {
    if (accountId !== null) {
      if (!d.api || account()?.id !== accountId) return { status: 401, body: null };
      const reply = await d.api.send(FEEDBACK_ROUTES.feedbackSend, { auth: { session: 'required', device: 'none' }, body: message });
      return reply.kind === 'signed-out' ? { status: 401, body: null } : { status: reply.status, body: reply.body };
    }
    try {
      return await requestDeadline(async signal => {
        const res = await d.fetch(d.origin + FEEDBACK_ROUTES.feedbackSend.path, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message), signal });
        return { status: res.status, body: res.ok ? await res.json() as unknown : null };
      }, FEEDBACK_SEND_MS);
    } catch { return { status: 0, body: null }; }
  }

  async function deliver(draft: FeedbackDraft): Promise<FeedbackOutcome> {
    if (d.origin === null) return 'closed';
    if (d.offline()) return 'failed';
    const session = account();
    if (draft.account !== null && session?.id !== draft.account) return 'signed-out';
    const replay = draft.kind === 'bug' ? draft.attachment.match : null, sent = { account: draft.account !== null, text: clean(draft.text) };
    const rest = draft.kind === 'bug' ? { ...sent, kind: draft.kind, tech: draft.attachment.tech } : { ...sent, kind: draft.kind, rating: draft.rating };
    const content = JSON.stringify([draft.account, rest, replay]);
    if (last?.content !== content) last = { content, id: d.newId(), bare: !!replay && new TextEncoder().encode(JSON.stringify(replay)).length > REPLAY_BODY_BYTES };
    const message = last, body = { ...rest, id: message.id };
    let reply = await post(replay && !message.bare ? { ...body, replay } as unknown as FeedbackMessage : body, draft.account);
    if (reply.status === 413 && replay && !message.bare) { message.bare = true; reply = await post(body, draft.account); }
    if (reply.status >= 200 && reply.status < 300 && isFeedbackReply(reply.body)) {
      last = null;
      if (draft.kind === 'feedback' && draft.rating !== null) d.rated();
      return replay && !reply.body.replay ? 'sent-without-replay' : 'sent';
    }
    if (reply.status === 401 && draft.account !== null) { refused = session?.session; void d.refreshAccount().catch(() => {}); return 'signed-out'; }
    if (reply.status === 404) { closed = true; return 'closed'; }
    if (reply.status === 429) return 'too-many';
    return reply.status >= 400 ? 'refused' : 'failed';
  }

  return {
    closed: () => closed,
    async check() { const on = await feedbackOpen(d); if (on !== null) closed = !on; },   // without an answer, sending tells
    account: () => { const a = account(); return a && { id: a.id, name: a.name }; },
    attachment: from => ({ tech: { ...d.device(), from }, match: d.lastReplay() }),
    send: draft => pending ??= deliver(draft).finally(() => { pending = null; }),
  };
}
