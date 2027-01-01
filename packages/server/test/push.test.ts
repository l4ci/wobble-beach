import { defaultPushSettings, type PushPayload, type PushSettings } from '@wobble/shared';
import { COMPLETE_LANGS } from '@wobble/shared/languages';
import { describe, expect, it, vi } from 'vitest';
import { createPush, isQuiet, payloadOf, secondsToQuiet, PUSH_HOST_MS, PUSH_INVITE_PAUSE_MS, PUSH_INVITES_PER_HOUR, PUSH_INVITES_PER_PAIR_HOUR, PUSH_READY_PER_ROOM, PUSH_READY_WAIT_MS, PUSH_PARALLEL, PUSH_QUEUE_MAX, type PushNote } from '../src/push';
import { PUSH_COPY, PUSH_TEAM_INVITE } from '../src/push-copy';
import { memoryPushStore } from '../src/push-store';
import type { PushResult, PushSendOptions, PushTarget } from '../src/web-push';

const NOON = Date.UTC(2026, 5, 15, 12), NIGHT = Date.UTC(2026, 5, 15, 23);
function world(result: PushResult | (() => Promise<PushResult>) = 'ok') {
  const clock = { t: NOON }, state = { watching: false, match: false };
  const store = memoryPushStore();
  const sent: { to: string; payload: PushPayload; options: PushSendOptions }[] = [];
  const push = createPush({
    store, now: () => clock.t, presence: { watching: () => state.watching, inMatch: () => state.match },
    web: { publicKey: 'pub', send: (target: PushTarget, payload, options) => { sent.push({ to: target.endpoint, payload: JSON.parse(payload) as PushPayload, options }); return typeof result === 'function' ? result() : Promise.resolve(result); } },
  });
  const device = (name: string, settings?: Partial<PushSettings>, lang = 'en', timeZone = 'UTC') =>
    store.save('ann', 's', { endpoint: name, p256dh: 'k', auth: 'a', lang, timeZone, settings: { ...defaultPushSettings(), ...settings } }, 1);
  const notify = async (note: PushNote, from?: string) => { const ok = await push.notify('ann', note, from); await push.idle(); return ok; };
  return { clock, state, store, sent, push, device, notify };
}
const invite: PushNote = { type: 'invite', name: 'Mia', path: '/#push=invite' };
const request: PushNote = { type: 'friend-request', name: 'Mia', path: '/#push=friends' };
const turn: PushNote = { type: 'tournament-turn', path: '/#push=tournament&room=x' };

describe('3210 push rules', () => {
  it('sends to every device in its language, with type, text and path only', async () => {
    const w = world();
    await w.device('phone', {}, 'de'); await w.device('laptop', {}, 'en');
    expect(await w.notify(invite)).toBe(true);
    expect(w.sent.map(s => s.payload)).toEqual([
      { type: 'invite', title: 'Match mit Freunden', body: 'Mia fordert dich heraus.', url: '/#push=invite' },
      { type: 'invite', title: 'Friend challenge', body: 'Mia challenges you.', url: '/#push=invite' },
    ]);
    expect(w.sent[0]!.options).toEqual({ ttl: 180, urgent: true });
  });

  it('sends nothing to a player whose game is open or who is in a match', async () => {
    const w = world(); await w.device('phone');
    w.state.watching = true;
    expect(await w.notify(invite)).toBe(false);
    w.state.watching = false; w.state.match = true;
    expect(await w.notify(turn)).toBe(false);
    expect(w.sent).toEqual([]);
  });

  it('follows the main switch and the switch of the type', async () => {
    const w = world();
    await w.device('off', { enabled: false }); await w.device('no-friends', { types: { ...defaultPushSettings().types, friend: false } });
    expect(await w.notify(request)).toBe(false);
    expect(await w.notify(invite)).toBe(true);
    expect(w.sent.map(s => s.to)).toEqual(['no-friends']);
  });

  it('drops messages from 22:00 to 8:00 in the stored time zone, except for a tournament', async () => {
    const at = (h: number) => Date.UTC(2026, 5, 15, h);
    expect([21, 22, 7, 8].map(h => isQuiet('UTC', at(h)))).toEqual([false, true, true, false]);
    // Berlin is two hours ahead in June; an unknown zone counts as UTC.
    expect([isQuiet('Europe/Berlin', at(20)), isQuiet('Europe/Berlin', at(6)), isQuiet('No/Where', at(23))]).toEqual([true, false, true]);
    const w = world(); w.clock.t = NIGHT;
    await w.device('phone');
    expect(await w.notify(invite)).toBe(false);
    expect(await w.notify(request)).toBe(false);
    expect(await w.notify(turn)).toBe(true);
    await w.device('phone', { quiet: false });
    expect(await w.notify(invite)).toBe(true);
  });

  it('tells a friend request once a day per sender, and nobody for an unknown or old room', async () => {
    const w = world(); await w.device('phone', { quiet: false });
    expect(await w.notify(request, 'mia')).toBe(true);
    expect(await w.notify(request, 'mia')).toBe(false);
    expect(await w.notify(request, 'tom')).toBe(true);
    w.clock.t += 86_400_000;
    expect(await w.notify(request, 'mia')).toBe(true);
    w.push.hosting('seat', 'ann');
    expect(await w.push.guestJoined('another')).toBe(0);
    w.clock.t += PUSH_HOST_MS;
    expect(await w.push.guestJoined('seat')).toBe(0);
  });

  it('invites by message once per pair in three minutes, and so often per receiver and hour', async () => {
    const w = world(); await w.device('phone');
    expect(await w.notify(invite, 'mia')).toBe(true);
    w.clock.t += PUSH_INVITE_PAUSE_MS - 1;
    expect(await w.notify(invite, 'mia')).toBe(false);
    w.clock.t += 1;
    expect(await w.notify(invite, 'mia')).toBe(true);
    for (let i = 2; i < PUSH_INVITES_PER_HOUR; i++) expect(await w.notify(invite, `friend-${i}`)).toBe(true);
    expect(await w.notify(invite, 'one-more')).toBe(false);
    expect(await w.notify(turn)).toBe(true);
    w.clock.t += 3_600_000;
    expect(await w.notify(invite, 'one-more')).toBe(true);
  });

  it('lets one sender use three of the places of a receiver in an hour', async () => {
    const w = world(); await w.device('phone');
    for (let i = 0; i < PUSH_INVITES_PER_PAIR_HOUR; i++) { expect(await w.notify(invite, 'mia')).toBe(true); w.clock.t += PUSH_INVITE_PAUSE_MS; }
    expect(await w.notify(invite, 'mia')).toBe(false);
    expect(await w.notify(invite, 'tom')).toBe(true);
    w.clock.t += 3_600_000;
    expect(await w.notify(invite, 'mia')).toBe(true);
  });

  it('tells a room host once per wait, gives the time that is left and stops after three messages', async () => {
    const w = world(); await w.device('phone', { quiet: false });
    w.push.hosting('seat', 'ann');
    expect(await w.push.guestJoined('seat')).toBe(PUSH_READY_WAIT_MS);
    w.clock.t += 60_000;
    w.push.hosting('seat', 'ann');
    expect(await w.push.guestJoined('seat')).toBe(PUSH_READY_WAIT_MS - 60_000);
    expect(w.sent).toHaveLength(1);
    for (let i = 1; i < PUSH_READY_PER_ROOM; i++) {
      w.clock.t += PUSH_READY_WAIT_MS;
      w.push.hosting('seat', 'ann');
      expect(await w.push.guestJoined('seat')).toBe(PUSH_READY_WAIT_MS);
    }
    w.clock.t += PUSH_READY_WAIT_MS;
    w.push.hosting('seat', 'ann');
    expect(await w.push.guestJoined('seat')).toBe(0);
    expect(w.sent).toHaveLength(PUSH_READY_PER_ROOM);
  });

  it('tells no wait when no message was accepted', async () => {
    const w = world('failed'); await w.device('phone', { quiet: false });
    w.push.hosting('seat', 'ann');
    expect(await w.push.guestJoined('seat')).toBe(0);
    expect(await w.push.guestJoined('unknown')).toBe(0);
  });

  it('ends the life of a friend message at the quiet hours and of an invite with the invite', async () => {
    const w = world(); await w.device('phone');
    w.clock.t = Date.UTC(2026, 5, 15, 21, 30);
    expect(secondsToQuiet('UTC', w.clock.t)).toBe(1800);
    await w.notify(request, 'mia');
    await w.device('phone', { quiet: false });
    await w.notify(request, 'tom');
    await w.notify(invite, 'mia');
    expect(w.sent.map(s => s.options.ttl)).toEqual([1800, 86_400, 180]);
    // A message that waited in the queue lives only for the rest of its time.
    const send = (await w.push.plan('ann', invite, 'tom'))!;
    const open: (() => void)[] = [];
    const slow = world(() => new Promise<PushResult>(done => open.push(() => done('ok'))));
    await slow.device('phone');
    for (let i = 0; i < PUSH_PARALLEL; i++) void (await slow.push.plan('ann', turn))!();
    void (await slow.push.plan('ann', invite, 'mia'))!();
    slow.clock.t += 100_000;
    while (open.length) { open.shift()!(); await new Promise(r => setImmediate(r)); }
    expect(slow.sent.at(-1)!.options.ttl).toBe(80);
    await send();
  });

  it('says whether a push service accepted the message', async () => {
    for (const [result, accepted] of [['ok', true], ['failed', false], ['gone', false]] as const) {
      const w = world(result); await w.device('phone');
      expect(await w.notify(turn)).toBe(accepted);
    }
  });

  it('sends a test whatever the switches and the hour say', async () => {
    const w = world(); w.clock.t = NIGHT; w.state.watching = true;
    await w.device('phone', { enabled: false });
    w.push.test((await w.store.list('ann'))[0]!);
    await w.push.idle();
    expect(w.sent.map(s => s.payload.type)).toEqual(['test']);
  });

  it('deletes an address that is gone and keeps one that failed', async () => {
    const gone = world('gone'); await gone.device('phone'); await gone.notify(invite);
    expect(await gone.store.list('ann')).toEqual([]);
    const failed = world('failed'); await failed.device('phone'); await failed.notify(invite);
    expect(await failed.store.list('ann')).toHaveLength(1);
  });

  it('bounds the sends at once and the queue', async () => {
    const open: (() => void)[] = [];
    const w = world(() => new Promise<PushResult>(done => open.push(() => done('ok'))));
    await w.device('phone');
    for (let i = 0; i < PUSH_QUEUE_MAX + PUSH_PARALLEL + 20; i++) void (await w.push.plan('ann', turn))!();
    expect(w.sent).toHaveLength(PUSH_PARALLEL);
    const drain = w.push.idle();
    while (open.length) { open.shift()!(); await new Promise(r => setImmediate(r)); }
    await drain;
    expect(w.sent).toHaveLength(PUSH_QUEUE_MAX + PUSH_PARALLEL);
  });

  it('is off without keys, and a failing store sends nothing', async () => {
    const off = createPush({ store: memoryPushStore(), now: () => NOON, presence: { watching: () => false, inMatch: () => false } });
    expect([off.enabled, off.publicKey, await off.notify('ann', invite)]).toEqual([false, undefined, false]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const w = world(); vi.spyOn(w.store, 'list').mockRejectedValue(new Error('down'));
    expect(await w.notify(invite)).toBe(false);
    warn.mockRestore();
  });

  it('has a short text for every type in every language', () => {
    expect(Object.keys(PUSH_COPY).sort()).toEqual([...COMPLETE_LANGS].sort());
    expect(Object.keys(PUSH_TEAM_INVITE).sort()).toEqual([...COMPLETE_LANGS].sort());
    for (const lang of COMPLETE_LANGS) expect(payloadOf(lang, { type: 'invite', name: 'Mia', path: '/', team: true }).body).toContain('Mia');
    for (const lang of COMPLETE_LANGS) {
      expect(Object.keys(PUSH_COPY[lang]).sort()).toEqual(Object.keys(PUSH_COPY.en).sort());
      for (const [type, [title, body]] of Object.entries(PUSH_COPY[lang])) {
        expect(title.length, `${lang} ${type}`).toBeLessThanOrEqual(30);
        expect(body.length, `${lang} ${type}`).toBeLessThanOrEqual(60);
        expect(body.includes('{name}')).toBe(PUSH_COPY.en[type as keyof typeof PUSH_COPY.en][1].includes('{name}'));
      }
    }
    // A name is put in as it is, `$` included; an unknown language reads as English.
    expect(payloadOf('xx', { type: 'invite', name: "$' Mia", path: '/' }).body).toBe("$' Mia challenges you.");
  });
});
