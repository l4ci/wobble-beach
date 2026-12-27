import { describe, expect, it } from 'vitest';
import { createPlaytestVotes } from '../../../src/app/playtest-votes';
import { KEYS } from '../../../src/storage/keys';

const ID = '11111111-1111-4111-8111-111111111111';
function make(over: { state?: unknown; status?: number; kv?: Map<string, string>; blocked?: boolean } = {}) {
  const kv = over.kv ?? new Map<string, string>(), sent: { url: string; body: unknown; credentials: unknown }[] = [];
  let status = over.status ?? 204, device: 'mouse' | 'tilt' | 'gamepad' = 'mouse';
  const votes = createPlaytestVotes({
    origin: 'https://api.test', newId: () => ID, device: () => device,
    kv: { get: k => { if (over.blocked) throw new Error('blocked'); return kv.get(k) ?? null; }, set: (k, v) => { if (over.blocked) throw new Error('blocked'); kv.set(k, v); } },
    fetch: (url, init) => {
      if (init?.method === 'GET') return Promise.resolve(new Response(JSON.stringify('state' in over ? over.state : { votes: true }), { status: 200 }));
      sent.push({ url: String(url), body: JSON.parse(init!.body as string), credentials: init!.credentials });
      return Promise.resolve(new Response(null, { status }));
    },
  });
  return { votes, kv, sent, answer: (s: number) => { status = s; }, steer: (d: typeof device) => { device = d; } };
}
const opinion = { votes: { crouch: 'up' as const }, comment: 'Good' };

describe('playtest votes (#2982)', () => {
  it('asks nothing while the server takes no votes, answers wrongly or is not there', async () => {
    expect(await make().votes.open()).toBe(true);
    for (const state of [{ votes: false }, {}, null]) expect(await make({ state }).votes.open()).toBe(false);
    const gone = createPlaytestVotes({ origin: '', newId: () => ID, device: () => 'mouse', kv: { get: () => null, set: () => {} }, fetch: () => Promise.reject(new Error('offline')) });
    expect(await gone.open()).toBe(false);
  });
  it('asks after the first finished match, then after every third, and never again once voted', async () => {
    const { votes } = make(), asked: boolean[] = [];
    expect(votes.feedback.due()).toBe(false);
    for (let i = 0; i < 7; i++) { votes.feedback.finished('bot'); asked.push(votes.feedback.due()); expect(votes.feedback.due(), 'once per match').toBe(false); }
    expect(asked).toEqual([true, false, false, true, false, false, true]);
    await votes.feedback.send(opinion);
    for (let i = 0; i < 6; i++) { votes.feedback.finished('bot'); expect(votes.feedback.due()).toBe(false); }
  });
  it('sends the thumbs, the comment, the kind of device, bot or online and one random number, and nothing else', async () => {
    const { votes, sent, steer } = make();
    steer('tilt'); votes.feedback.finished('online');
    await votes.feedback.send({ votes: { crouch: 'up' }, comment: ' a\tb\r\nc ' });
    expect(sent).toEqual([{ url: 'https://api.test/playtest/votes', credentials: 'omit', body: { id: ID, device: 'touch', mode: 'online', votes: { crouch: 'up' }, comment: 'a b\nc' } }]);
  });
  it('remembers the last opinion on this device, and forgets it when it is taken back', async () => {
    const kv = new Map<string, string>();
    await make({ kv }).votes.feedback.send(opinion);
    const later = make({ kv });
    expect(later.votes.feedback.last()).toEqual(opinion);
    await later.votes.feedback.send({ votes: {}, comment: '' });
    expect((later.sent[0]!.body as { id: string }).id).toBe(ID);
    expect(make({ kv }).votes.feedback.last()).toEqual({ votes: {}, comment: '' });
    expect(kv.get(KEYS.playtest)).not.toContain(ID);
  });
  it('fails when the server refuses, and keeps the earlier opinion', async () => {
    const { votes, answer } = make();
    await votes.feedback.send(opinion);
    answer(429);
    await expect(votes.feedback.send({ votes: { dive: 'down' }, comment: '' })).rejects.toThrow();
    expect(votes.feedback.last()).toEqual(opinion);
  });
  it('works without storage and with broken storage', async () => {
    const { votes, sent } = make({ blocked: true });
    votes.feedback.finished('bot'); expect(votes.feedback.due()).toBe(true);
    await votes.feedback.send(opinion); expect(sent).toHaveLength(1);
    expect(make({ kv: new Map([[KEYS.playtest, '{"id":5,"votes":{"x":1}}']]) }).votes.feedback.last()).toEqual({ votes: {}, comment: '' });
  });
});
