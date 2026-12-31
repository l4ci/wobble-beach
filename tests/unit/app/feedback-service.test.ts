import { describe, expect, it } from 'vitest';
import { isFeedbackMessage, REPLAY_BODY_BYTES } from '@wobble/shared/protocol';
import { accountApi } from '../../../src/app/account-request';
import { browserName, createFeedbackService, deviceKind, type FeedbackDeps } from '../../../src/app/feedback-service';
import type { FeedbackDraft } from '../../../src/ui/contracts/feedback';
import type { ReplayDoc } from '../../../src/storage/replay-codec';

const UUID = (n: number): string => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;
const DEVICE = { version: '0.39.0', browser: 'Chrome 143, Windows', device: 'desktop', screen: '1280x800', lang: 'en' } as const;
/** A stored match with everything a leak would show: ids, names, a public id. */
const MATCH = { id: 'match-77', createdAt: 5, names: ['Sunny', 'Mia'], body: 'INPUTS', publicIds: ['pub-1', null] } as unknown as ReplayDoc;
type Answer = { status: number; body?: unknown } | Error;
const ok = (replay = false): Answer => ({ status: 200, body: { replay } });

/** A signed-in player with a device key and a stored replay, unless the test says otherwise. */
function make(over: { answers?: Answer[]; signedIn?: boolean; replay?: ReplayDoc | null; offline?: boolean; origin?: string | null; hold?: boolean } = {}) {
  const calls: { url: string; init: RequestInit; body: Record<string, unknown> }[] = [], answers = [...over.answers ?? []];
  let session = over.signedIn === false ? null : { accountId: 'acc-1', csrfToken: 'csrf-1' }, ids = 0, refreshed = 0, rated = 0, release = (): void => {};
  const gate = over.hold ? new Promise<void>(resolve => { release = resolve; }) : null;
  const fetchFake = async (url: unknown, init: RequestInit = {}): Promise<Response> => {
    calls.push({ url: String(url), init, body: init.body ? JSON.parse(init.body as string) as Record<string, unknown> : {} });
    await gate;
    const answer = answers.shift() ?? ok(true);
    if (answer instanceof Error) throw answer;
    return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status });
  };
  const origin = over.origin === undefined ? '/api' : over.origin;
  const deps: FeedbackDeps = {
    origin, fetch: fetchFake, newId: () => UUID(++ids), offline: () => over.offline ?? false,
    api: accountApi({ origin, fetch: fetchFake as typeof fetch, build: 'build-9' })?.({ identity: () => session, deviceToken: () => 'device-key-secret' }) ?? null,
    account: () => session && { id: session.accountId, name: 'Sunny', session },
    refreshAccount: () => { refreshed++; return Promise.resolve(); },
    lastReplay: () => over.replay === undefined ? MATCH : over.replay, device: () => DEVICE, rated: () => { rated++; },
  };
  const service = createFeedbackService(deps);
  return { service, calls, release, refreshed: () => refreshed, rated: () => rated, signIn: (accountId: string | null) => { session = accountId ? { accountId, csrfToken: `csrf-${accountId}` } : null; },
    bug: (text = 'The ball went through the net.', account: string | null = null): FeedbackDraft => ({ kind: 'bug', account, text, attachment: service.attachment('m-settings') }) };
}
const note = (over: Partial<Extract<FeedbackDraft, { kind: 'feedback' }>> = {}): FeedbackDraft => ({ kind: 'feedback', account: null, text: 'Great game', rating: 5, ...over });
const headersOf = (init: RequestInit): Record<string, string> => init.headers as Record<string, string>;

describe('feedback on the wire (#3096)', () => {
  it('reports a rating that arrived, and nothing else: the game does not ask for one soon after', async () => {
    const { service, rated, bug } = make({ answers: [{ status: 500 }, ok()] });
    expect(await service.send(note())).toBe('refused'); expect(rated()).toBe(0);
    await service.send(note()); expect(rated()).toBe(1);
    await service.send(note({ rating: null })); await service.send(bug()); expect(rated()).toBe(1);
  });
  it('sends an anonymous message of a signed-in player without anything that names the player', async () => {
    const { service, calls } = make();
    expect(await service.send(note())).toBe('sent');
    expect(calls).toHaveLength(1);
    const { url, init, body } = calls[0]!;
    expect(url).toBe('/api/feedback');
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit' });
    expect(headersOf(init)).toEqual({ 'Content-Type': 'application/json' });
    expect(body).toEqual({ id: UUID(1), kind: 'feedback', account: false, text: 'Great game', rating: 5 });
    expect(JSON.stringify(calls)).not.toMatch(/csrf|device-key|acc-1|Sunny|match-77|build-9/);
  });
  it('sends the bug report of a guest without a login, with the data the form showed', async () => {
    const { service, calls, bug } = make({ signedIn: false });
    expect(await service.send(bug())).toBe('sent');
    const { init, body } = calls[0]!;
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit' });
    expect(headersOf(init)).toEqual({ 'Content-Type': 'application/json' });
    expect(body).toEqual({ id: UUID(1), kind: 'bug', account: false, text: 'The ball went through the net.', tech: { ...DEVICE, from: 'm-settings' }, replay: MATCH });
    expect(isFeedbackMessage(body)).toBe(true);
  });
  it('sends an account message with the session and its CSRF token, never with the device key', async () => {
    const { service, calls, bug } = make();
    for (const draft of [note({ account: 'acc-1' }), bug('Broken', 'acc-1')]) expect(await service.send(draft)).toBe('sent');
    for (const { init, body } of calls) {
      expect(init.credentials).toBe('same-origin');
      expect(headersOf(init)).toMatchObject({ 'X-CSRF-Token': 'csrf-1' });
      expect(headersOf(init)).not.toHaveProperty('Authorization');
      expect(body.account).toBe(true);
      expect(isFeedbackMessage(body)).toBe(true);
    }
    expect(JSON.stringify(calls)).not.toContain('acc-1');   // the server reads the account from the session
  });
  it('sends no replay field when no match is stored', async () => {
    const { service, calls, bug } = make({ replay: null, answers: [ok(false)] });
    expect(await service.send(bug())).toBe('sent');
    expect(calls[0]!.body).not.toHaveProperty('replay');
  });
  it('takes unpaired surrogates and control characters out of the text and keeps line breaks and emoji', async () => {
    const { service, calls } = make();
    await service.send(note({ text: ' a\u0000b\r\nc\ud800d\u007f\te 🏐 ' }));
    expect(calls[0]!.body.text).toBe('ab\ncd e 🏐');
    await service.send(note({ text: `${'x'.repeat(999)}🏐` }));
    expect(calls[1]!.body.text).toBe('x'.repeat(999));
    await service.send(note({ text: 'a\ud83c\u0001\udfd0b' }));   // the halves must not join into a pair
    expect(calls[2]!.body.text).toBe('ab');
  });
  it('3206 does not cut a joined emoji apart at the limit', async () => {
    const { service, calls } = make();
    await service.send(note({ text: `${'x'.repeat(995)}\u{1F468}\u200d\u{1F469}\u200d\u{1F467}` }));
    expect(calls[0]!.body.text).toBe('x'.repeat(995));
  });
});

describe('outcomes', () => {
  it.each<[string, Answer, string]>([
    ['404', { status: 404 }, 'closed'], ['429', { status: 429 }, 'too-many'], ['400', { status: 400 }, 'refused'], ['503', { status: 503 }, 'refused'],
    ['no network', new Error('offline'), 'failed'], ['an answer that is not ours', { status: 200, body: { hello: 1 } }, 'failed'],
  ])('%s', async (_name, answer, outcome) => {
    for (const account of [null, 'acc-1']) expect(await make({ answers: [answer] }).service.send(note({ account }))).toBe(outcome);
  });
  it('sends nothing while the browser is offline or the build has no server', async () => {
    const offline = make({ offline: true }), none = make({ origin: null });
    expect(await offline.service.send(note())).toBe('failed');
    expect(none.service.closed()).toBe(true);
    expect(await none.service.send(note())).toBe('closed');
    expect([...offline.calls, ...none.calls]).toEqual([]);
  });
  it('is signed out after a 401: the account is gone from the form, and nothing goes out again by itself', async () => {
    const { service, calls, refreshed, signIn } = make({ answers: [{ status: 401 }] });
    expect(await service.send(note({ account: 'acc-1' }))).toBe('signed-out');
    expect(service.account()).toBeNull();
    expect(calls).toHaveLength(1);
    expect(refreshed()).toBe(1);
    signIn('acc-1');
    expect(service.account()).toEqual({ id: 'acc-1', name: 'Sunny' });
  });
  it('sends nothing under another account than the form named', async () => {
    const { service, calls, signIn } = make();
    signIn('acc-2');
    expect(await service.send(note({ account: 'acc-1' }))).toBe('signed-out');
    expect(calls).toEqual([]);
    expect(service.account()?.id).toBe('acc-2');
  });
  it('knows from the server that it takes no messages, and that it takes them again', async () => {
    const { service, calls } = make({ answers: [{ status: 200, body: { on: false } }, new Error('offline'), { status: 200, body: { on: true } }, { status: 404 }] });
    expect(service.closed()).toBe(false);
    await service.check(); expect(service.closed()).toBe(true);
    await service.check(); expect(service.closed()).toBe(true);
    await service.check(); expect(service.closed()).toBe(false);
    await service.check(); expect(service.closed()).toBe(true);
    expect(calls[0]!.init).toMatchObject({ method: 'GET', credentials: 'omit' });
  });
});

describe('the replay of a bug report', () => {
  it('tells when the server did not keep it', async () => {
    const { service, bug } = make({ answers: [ok(false)] });
    expect(await service.send(bug())).toBe('sent-without-replay');
  });
  it('goes again without it after a 413, otherwise the same, also at the next try', async () => {
    const { service, calls, bug } = make({ answers: [{ status: 413 }, { status: 503 }, ok(false)] });
    expect(await service.send(bug())).toBe('refused');
    expect(await service.send(bug())).toBe('sent-without-replay');
    const [first, second, third] = calls.map(c => c.body);
    const { replay, ...rest } = first!;
    expect(replay).toEqual(MATCH);
    expect(second).toEqual(rest);
    expect(third).toEqual(rest);
  });
  it('stays behind when it is over the limit', async () => {
    const { service, calls, bug } = make({ replay: { ...MATCH, body: 'é'.repeat(REPLAY_BODY_BYTES / 2) }, answers: [ok(false)] });
    expect(await service.send(bug())).toBe('sent-without-replay');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).not.toHaveProperty('replay');
  });
});

describe('the id of a message', () => {
  const failing = (): ReturnType<typeof make> => make({ answers: Array.from({ length: 9 }, () => ({ status: 503 })) });
  it('stays the same for a retry and changes with every change of the content', async () => {
    const { service, calls, bug } = failing();
    const drafts = [note(), note(), note({ rating: 4 }), note({ rating: 4, text: 'Other' }), note({ rating: 4, text: 'Other', account: 'acc-1' }), bug('Other'), bug('Other'), bug('Other', 'acc-1')];
    for (const draft of drafts) await service.send(draft);
    expect(calls.map(c => c.body.id)).toEqual([1, 1, 2, 3, 4, 5, 5, 6].map(UUID));
  });
  it('is a new one after a message arrived', async () => {
    const { service, calls } = make({ answers: [ok(), ok()] });
    await service.send(note()); await service.send(note());
    expect(calls.map(c => c.body.id)).toEqual([UUID(1), UUID(2)]);
  });
  it('goes out once for a double tap', async () => {
    const { service, calls, release } = make({ hold: true });
    const both = Promise.all([service.send(note()), service.send(note())]);
    release();
    expect(await both).toEqual(['sent', 'sent']);
    expect(calls).toHaveLength(1);
  });
});

describe('the technical data', () => {
  it('shows what is sent: the same object, with the screen the player came from', () => {
    const { service } = make();
    expect(service.attachment('m-step1')).toEqual({ tech: { ...DEVICE, from: 'm-step1' }, match: MATCH });
  });
  it.each([
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36', 0, 'Chrome 143, Windows'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0', 0, 'Edge 143, Windows'],
    ['Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36', 5, 'Chrome 143, Android 16'],
    ['Mozilla/5.0 (Linux; Android 16; SM-S931B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36', 5, 'Samsung Internet 29, Android 16'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1', 5, 'Safari 26, iOS 26'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1', 5, 'Chrome 143, iOS 26'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15', 0, 'Safari 26, macOS'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15', 5, 'Safari 26, iPadOS'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0', 0, 'Firefox 145, Linux'],
    ['', 0, 'Unknown browser'],
  ])('names the browser and the system: %s', (ua, touch, name) => { expect(browserName(ua, touch)).toBe(name); });
  it('tells a phone from a tablet and a computer', () => {
    expect([deviceKind('Safari 26, iOS 26', 393), deviceKind('Safari 26, iPadOS', 820), deviceKind('Chrome 143, Android 16', 412), deviceKind('Chrome 143, Android 16', 800), deviceKind('Chrome 143, Windows', 500)])
      .toEqual(['phone', 'tablet', 'phone', 'tablet', 'desktop']);
  });
});
