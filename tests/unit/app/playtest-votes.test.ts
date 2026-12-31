import { isPlaytestVoteMessage } from '@wobble/shared/protocol';
import { describe, expect, it } from 'vitest';
import { createPlaytestVotes } from '../../../src/app/playtest-votes';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { KEYS } from '../../../src/storage/keys';

const ID = '11111111-1111-4111-8111-111111111111';
function make(over: { state?: unknown; status?: number; kv?: Map<string, string>; blocked?: boolean; offline?: boolean; newId?: string } = {}) {
  const kv = over.kv ?? new Map<string, string>(), sent: { url: string; body: { id: string }; credentials: unknown }[] = [];
  let status = over.status ?? 204, device: 'mouse' | 'tilt' | 'gamepad' = 'mouse';
  const votes = createPlaytestVotes({
    origin: 'https://api.test', newId: () => over.newId ?? ID, device: () => device, offline: () => over.offline ?? false, time: () => 0, useNumbers: () => {},
    kv: { get: k => { if (over.blocked) throw new Error('blocked'); return kv.get(k) ?? null; }, set: (k, v) => { if (over.blocked) throw new Error('blocked'); kv.set(k, v); } },
    fetch: (url, init) => {
      if (init?.method === 'GET') return Promise.resolve(new Response(JSON.stringify('state' in over ? over.state : { votes: true }), { status: 200 }));
      sent.push({ url: String(url), body: JSON.parse(init!.body as string) as { id: string }, credentials: init!.credentials });
      return Promise.resolve(new Response(null, { status }));
    },
  });
  return { votes, kv, sent, answer: (s: number) => { status = s; }, steer: (d: typeof device) => { device = d; } };
}
const opinion = { votes: { crouch: 'up' as const }, comment: 'Good' };

describe('playtest votes (#2982)', () => {
  it.each([
    ['an emoji of two units', `${'x'.repeat(299)}\u{1F3D0}`, 'x'.repeat(299)],
    ['a joined emoji', `${'x'.repeat(297)}\u{1F468}\u200d\u{1F469}`, 'x'.repeat(297)],
    ['an emoji that ends at the limit', `${'x'.repeat(298)}\u{1F3D0}y`, `${'x'.repeat(298)}\u{1F3D0}`],
    ['half a pair pasted in', 'a\ud83cb', 'ab'],
  ])('3206 sends a comment the server accepts: %s', async (_, comment, want) => {
    const { votes, sent } = make();
    await votes.refresh(); await votes.send({ votes: {}, comment });
    expect((sent[0]!.body as { comment?: string }).comment).toBe(want);
    expect(isPlaytestVoteMessage(sent[0]!.body)).toBe(true);
  });
  it('offers a vote only when the server takes them', async () => {
    const offers = async (over: Parameters<typeof make>[0]) => { const { votes } = make(over); await votes.refresh(); return votes.offers(); };
    expect(await offers({})).toBe('vote');
    for (const state of [{ votes: false }, {}, null]) expect(await offers({ state })).toBeNull();
  });
  it('asks the server again at the next visit when no answer came, and not after one', async () => {
    let up = false, asked = 0;
    const votes = createPlaytestVotes({ origin: '', newId: () => ID, device: () => 'mouse', offline: () => false, time: () => 0, useNumbers: () => {}, kv: { get: () => null, set: () => {} },
      fetch: () => { asked++; return up ? Promise.resolve(new Response('{"votes":true}')) : Promise.reject(new Error('offline')); } });
    votes.finished('bot', 1); await votes.refresh();
    expect([votes.offers(), votes.due()]).toEqual([null, false]);
    up = true; await votes.refresh(); await votes.refresh();
    expect([asked, votes.offers(), votes.due(), votes.due()]).toEqual([2, 'vote', true, false]);
  });
  it('lets a player who voted delete while the votes are switched off, asks nothing, and offers nothing to others', async () => {
    const kv = new Map<string, string>();
    const first = make({ kv }); await first.votes.refresh(); await first.votes.send(opinion);
    const { votes, sent } = make({ kv, state: { votes: false } });
    await votes.refresh(); votes.finished('bot', 1);
    expect([votes.offers(), votes.due()]).toEqual(['delete', false]);
    await votes.send({ votes: {}, comment: '' });
    expect(sent[0]!.body).toMatchObject({ id: ID, votes: {}, comment: '' });
    expect(votes.offers()).toBeNull();
  });
  it('two tabs share one number: a match left in one tab keeps the vote of the other', async () => {
    const kv = new Map<string, string>(), a = make({ kv }), b = make({ kv });
    await a.votes.refresh(); await b.votes.refresh();
    await a.votes.send(opinion);
    b.votes.finished('bot', 1);
    expect([b.votes.due(), b.votes.last()]).toEqual([false, opinion]);
    const reloaded = make({ kv, newId: 'another-id' });
    expect(reloaded.votes.last()).toEqual(opinion);
    await b.votes.send({ votes: { dive: 'up' }, comment: '' });
    await reloaded.votes.send({ votes: {}, comment: '' });
    expect([...b.sent, ...reloaded.sent].map(s => s.body.id)).toEqual([ID, ID]);
    expect(a.votes.last()).toEqual({ votes: {}, comment: '' });
  });
  it('a refusal in one tab does not take back what another tab sent since', async () => {
    const kv = new Map<string, string>(), a = make({ kv, status: 429 }), b = make({ kv });
    await a.votes.refresh(); await b.votes.refresh();
    const refused = a.votes.send({ votes: { dive: 'down' }, comment: '' });
    await b.votes.send(opinion);
    await expect(refused).rejects.toThrow();
    expect(b.votes.last()).toEqual(opinion);
    expect(b.sent[0]!.body.id).toBe(a.sent[0]!.body.id);
  });
  it('a first vote that never left, offline or refused, lets the question come again', async () => {
    for (const over of [{ offline: true }, { status: 429 }]) {
      const { votes, sent } = make(over);
      await votes.refresh(); votes.finished('bot', 1); expect(votes.due()).toBe(true);
      await expect(votes.send(opinion)).rejects.toThrow();
      expect(sent).toHaveLength(over.offline ? 0 : 1);
      expect(votes.last()).toEqual({ votes: {}, comment: '' });
      expect([1, 2, 3].map(() => { votes.finished('bot', 1); return votes.due(); })).toEqual([false, false, true]);
    }
  });
  it('a lost answer leaves one row: the second try and the deletion use the same number', async () => {
    const rows = new Map<string, unknown>(), kv = new Map<string, string>();
    let n = 0, lose = true;
    const device = () => createPlaytestVotes({ origin: '', newId: () => `id-${++n}`, device: () => 'mouse', offline: () => false, time: () => 0, useNumbers: () => {}, kv: { get: k => kv.get(k) ?? null, set: (k, v) => { kv.set(k, v); } },
      fetch: (_url, init) => {
        if (init?.method === 'GET') return Promise.resolve(new Response('{"votes":true}'));
        const { id, votes, comment } = JSON.parse(init!.body as string) as { id: string; votes: object; comment: string };
        if (Object.keys(votes).length || comment) rows.set(id, votes); else rows.delete(id);
        return lose ? Promise.reject(new Error('lost')) : Promise.resolve(new Response(null, { status: 204 }));
      } });
    const first = device(); await first.refresh();
    await expect(first.send(opinion)).rejects.toThrow();
    lose = false;
    const reloaded = device();
    expect(reloaded.last()).toEqual(opinion);
    await reloaded.send({ votes: { dive: 'up' }, comment: '' });
    expect([...rows.keys()]).toEqual(['id-1']);
    await reloaded.send({ votes: {}, comment: '' });
    expect(rows.size).toBe(0);
  });
  it('asks after the first finished match, then after every third, and never again once voted', async () => {
    const { votes } = make(), asked: boolean[] = [];
    await votes.refresh();
    expect(votes.due()).toBe(false);
    for (let i = 0; i < 7; i++) { votes.finished('bot', 1); asked.push(votes.due()); expect(votes.due(), 'once per match').toBe(false); }
    expect(asked).toEqual([true, false, false, true, false, false, true]);
    await votes.send(opinion);
    for (let i = 0; i < 6; i++) { votes.finished('bot', 1); expect(votes.due()).toBe(false); }
  });
  it('sends the thumbs, the comment, the kind of device, bot or online and one random number, and nothing else', async () => {
    const { votes, sent, steer } = make();
    steer('tilt'); votes.finished('online', 1);
    await votes.send({ votes: { crouch: 'up' }, comment: ' a\tb\r\nc ' });
    expect(sent).toEqual([{ url: 'https://api.test/playtest/votes', credentials: 'omit', body: { id: ID, device: 'touch', mode: 'online', votes: { crouch: 'up' }, comment: 'a b\nc' } }]);
  });
  it('remembers the last opinion on this device, and forgets it when it is taken back', async () => {
    const kv = new Map<string, string>();
    const first = make({ kv }); await first.votes.refresh(); await first.votes.send(opinion);
    const later = make({ kv });
    expect(later.votes.last()).toEqual(opinion);
    await later.votes.send({ votes: {}, comment: '' });
    expect((later.sent[0]!.body as { id: string }).id).toBe(ID);
    expect(make({ kv }).votes.last()).toEqual({ votes: {}, comment: '' });
    expect(kv.get(KEYS.playtest)).not.toContain(ID);
  });
  it('fails when the server refuses, and keeps the earlier opinion', async () => {
    const { votes, answer } = make(); await votes.refresh();
    await votes.send(opinion);
    answer(429);
    await expect(votes.send({ votes: { dive: 'down' }, comment: '' })).rejects.toThrow();
    expect(votes.last()).toEqual(opinion);
  });
  it('keeps its own copy when the storage can be read but not written', async () => {
    const ids: string[] = [];
    let n = 0;
    const votes = createPlaytestVotes({ origin: '', newId: () => `id-${++n}`, device: () => 'mouse', offline: () => false, time: () => 0, useNumbers: () => {}, kv: { get: () => '{"played":2}', set: () => { throw new Error('full'); } },
      fetch: (_url, init) => { ids.push((JSON.parse(init!.body as string) as { id: string }).id); return Promise.resolve(new Response(null, { status: 204 })); } });
    await votes.send(opinion); expect(votes.last()).toEqual(opinion);
    await votes.send({ votes: {}, comment: '' });
    expect(ids).toEqual(['id-1', 'id-1']);
  });
  it('works without storage and with broken storage', async () => {
    const { votes, sent } = make({ blocked: true });
    await votes.refresh();
    votes.finished('bot', 1); expect(votes.due()).toBe(true);
    await votes.send(opinion); expect(sent).toHaveLength(1);
    expect(make({ kv: new Map([[KEYS.playtest, '{"id":5,"votes":{"x":1}}']]) }).votes.last()).toEqual({ votes: {}, comment: '' });
  });
});

describe('3065 the numbers of the moves and the votes on them', () => {
  const OTHER = { ...MOVES_STANDARD, spikePower: 1.2 }, one = { no: 1, numbers: MOVES_STANDARD }, two = { no: 2, numbers: OTHER };
  function rig(first: unknown, kv = new Map<string, string>()) {
    let state = first, time = 0, asked = 0;
    const use: unknown[] = [], sent: Record<string, unknown>[] = [];
    const votes = createPlaytestVotes({ origin: '', newId: () => ID, device: () => 'mouse', offline: () => false, time: () => time, useNumbers: n => { use.push(n); },
      kv: { get: k => kv.get(k) ?? null, set: (k, v) => { kv.set(k, v); } },
      fetch: (_url, init) => {
        if (init?.method === 'GET') { asked++; return state === null ? Promise.reject(new Error('offline')) : Promise.resolve(new Response(JSON.stringify(state))); }
        sent.push(JSON.parse(init!.body as string) as Record<string, unknown>); return Promise.resolve(new Response(null, { status: 204 }));
      } });
    return { votes, use, sent, kv, asked: () => asked, to: (s: unknown, ms = 0) => { state = s; time += ms; } };
  }
  it('AC-3 asks again after a minute, not before, and uses what the server says', async () => {
    const r = rig({ votes: true, set: one });
    await r.votes.refresh(); await r.votes.refresh();
    r.to({ votes: true, set: two }, 59_999); await r.votes.refresh();
    expect([r.asked(), r.use]).toEqual([1, [MOVES_STANDARD]]);
    r.to({ votes: true, set: two }, 1); await r.votes.refresh();
    expect([r.asked(), r.use]).toEqual([2, [MOVES_STANDARD, OTHER]]);
  });
  it('AC-7 without a server uses the last known numbers, also after a reload, and keeps the votes open', async () => {
    const r = rig({ votes: true, set: two }); await r.votes.refresh();
    r.to(null, 60_000); await r.votes.refresh();
    expect([r.votes.offers(), r.use]).toEqual(['vote', [OTHER]]);
    expect(rig(null, r.kv).use).toEqual([OTHER]);
    expect(rig(null).use).toEqual([]);
  });
  it('AC-7 ignores numbers this version cannot play, from the server and from the storage', async () => {
    for (const bad of [{ ...OTHER, spikePower: 9 }, { ...OTHER, v: 3 }, { v: 2 }]) {
      const r = rig({ votes: true, set: { no: 3, numbers: bad } }); await r.votes.refresh();
      expect([r.votes.offers(), r.use]).toEqual([null, []]);   // no vote about a set this version cannot name
      expect(rig(null, new Map([[KEYS.playtest, JSON.stringify({ active: { no: 3, numbers: bad } })]])).use).toEqual([]);
    }
  });
  it('AC-8 votes on the set of the match that was played, and asks again for another set', async () => {
    const r = rig({ votes: true, set: one }); await r.votes.refresh();
    r.votes.finished('bot', MOVES_STANDARD); expect(r.votes.due()).toBe(true);
    await r.votes.send(opinion);
    r.to({ votes: true, set: two }, 60_000); await r.votes.refresh();
    r.votes.finished('bot', MOVES_STANDARD);   // a match that began before the change
    expect(r.votes.last()).toEqual(opinion);
    r.votes.finished('bot', OTHER); r.votes.finished('bot', OTHER);
    expect([r.votes.last(), r.votes.due()]).toEqual([{ votes: {}, comment: '' }, true]);
    await r.votes.send({ votes: { dive: 'down' }, comment: '' });
    expect(r.sent.map(b => [b.id, b.set])).toEqual([[ID, 1], [ID, 2]]);
  });
  it('AC-8 learns the set of a host it did not know from the server before it asks', async () => {
    const r = rig({ votes: true, set: one }); await r.votes.refresh();
    r.to({ votes: true, set: two }); r.votes.finished('online', OTHER);
    expect(r.votes.due()).toBe(false);
    await r.votes.refresh();
    expect([r.asked(), r.votes.due()]).toEqual([2, true]);
    await r.votes.send(opinion); expect(r.sent[0]).toMatchObject({ set: 2, mode: 'online' });
  });
  it('AC-7 keeps the last known set while the server cannot read its sets, or has the playtest switched off', async () => {
    for (const state of [{ votes: true, online: true, set: null }, { votes: false, set: null }]) {
      const r = rig({ votes: true, set: two }); await r.votes.refresh();
      r.to(state, 60_000); await r.votes.refresh();
      expect(r.use).toEqual([OTHER]); expect(rig(null, r.kv).use).toEqual([OTHER]);
    }
  });
  it('AC-7 goes back to the standard numbers at a server that has no sets', async () => {
    const r = rig({ votes: true, set: two }); await r.votes.refresh();
    r.to({ votes: true }, 60_000); await r.votes.refresh();
    expect(r.use).toEqual([OTHER, null]); expect(rig(null, r.kv).use).toEqual([]);
  });
  it('AC-8 takes no vote while the set is unknown, so none is counted for version 1', async () => {
    const r = rig({ votes: true, online: true, set: null }); await r.votes.refresh();
    expect(r.votes.offers()).toBeNull();
    r.votes.finished('bot', MOVES_STANDARD);
    expect([r.votes.offers(), r.votes.due()]).toEqual([null, false]);
    await expect(r.votes.send(opinion)).rejects.toThrow('not known'); expect(r.sent).toEqual([]);
    r.to({ votes: true, online: true, set: one }); await r.votes.refresh();
    expect([r.votes.offers(), r.votes.due()]).toEqual(['vote', true]);
    await r.votes.send(opinion); expect(r.sent[0]).toMatchObject({ set: 1 });
  });
  it('AC-8 a match on an unknown set stays unknown after a reload, until the server names its set', async () => {
    const r = rig({ votes: true, set: one }); await r.votes.refresh(); r.votes.finished('online', OTHER);
    const again = rig({ votes: true, set: one }, r.kv); await again.votes.refresh();
    expect([again.votes.offers(), again.votes.due()]).toEqual([null, false]);
    await expect(again.votes.send(opinion)).rejects.toThrow('not known');
    const named = rig({ votes: true, set: two }, r.kv); await named.votes.refresh();
    expect(named.votes.offers()).toBe('vote');
    await named.votes.send(opinion); expect(named.sent[0]).toMatchObject({ set: 2, mode: 'online' });
  });
  it('sends no set to a server that names none, and lets a player delete the votes on older sets', async () => {
    const old = rig({ votes: true }); await old.votes.refresh(); await old.votes.send(opinion);
    expect(old.sent[0]).not.toHaveProperty('set');
    const r = rig({ votes: true, set: two }, old.kv); await r.votes.refresh();
    expect([r.votes.last(), r.votes.holds()]).toEqual([{ votes: {}, comment: '' }, true]);
    await r.votes.send({ votes: {}, comment: '' });
    expect(r.votes.holds()).toBe(false);
  });
});
