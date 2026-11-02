import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { delayFor, guestHandshake, hostHandshake, type HandshakeGuest, type HandshakeHost } from '../../../src/net/handshake';
import type { Cosmetics, NetMsg } from '../../../src/net/protocol';
import { fakeLink, type FakeLink } from './fake-channel';

const TICK = 1000 / 60;
const HOST_COS: Cosmetics = { name: 'Hosti', color: '#ff7a1a', skin: { id: 'bumps', parts: ['hat'] } };
const GUEST_COS: Cosmetics = { name: 'Gasti', color: '#2f8cff', skin: { id: 'stripes', parts: [] } };
const RULES: RuleInputs = { mode: 'online', custom: { ...CUSTOM_DEFAULT, on: true, points: 10, touches: 2 }, turbo: false, setsMode: 3 };

/** One link tick is 50 ms of fake time, so latency 1 means 50 ms each way. */
function setup(opts: { hostBuild?: string; guestBuild?: string; duplicate?: number; tamper?: (m: NetMsg) => NetMsg } = {}) {
  const link: FakeLink = fakeLink({ seed: 7, minLatency: 1, maxLatency: 1, jitter: 0, duplicate: opts.duplicate ?? 0, tamper: opts.tamper ? (m, from) => (from === 0 ? opts.tamper!(m) : m) : undefined });
  let clock = 0;
  const sent: NetMsg[] = [];
  const spy = (c: typeof link.ends[0]) => ({ ...c, send: (m: NetMsg) => { sent.push(m); c.send(m); } });
  const host: HandshakeHost = hostHandshake({ channel: spy(link.ends[0]), build: opts.hostBuild ?? 'aaa', rules: RULES, seed: 12345, ballStyle: 3, cosmetics: HOST_COS, now: () => clock, tickMs: TICK });
  const guest: HandshakeGuest = guestHandshake({ channel: link.ends[1], build: opts.guestBuild ?? 'aaa', cosmetics: GUEST_COS });
  const outcome = <T>(p: Promise<T>) => {
    const o: { value?: T; error?: unknown; done: boolean } = { done: false };
    p.then(v => { o.value = v; o.done = true; }, e => { o.error = e; o.done = true; });
    return o;
  };
  async function pump(ticks = 40) {
    for (let i = 0; i < ticks; i++) { clock += 50; link.advance(); await Promise.resolve(); await Promise.resolve(); }
  }
  return { host, guest, sent, pump, host_: outcome(host.result), preview: outcome(guest.preview), started: outcome(guest.started) };
}

describe('delayFor', () => {
  it('maps rtt to frames, clamped to 2..8', () => {
    expect(delayFor(100, TICK)).toBe(4);
    expect(delayFor(0, TICK)).toBe(2);
    expect(delayFor(1000, TICK)).toBe(8);
  });
});

describe('handshake', () => {
  it('AC-1: guest previews host rules before start; both sides end with the same result', async () => {
    const s = setup();
    await s.pump();
    expect(s.preview.value).toEqual({ rules: RULES, seed: 12345, ballStyle: 3, host: HOST_COS });
    expect(s.started.done).toBe(false);
    expect(s.host_.done).toBe(true);
    s.host.start();
    await s.pump(5);
    expect(s.started.value).toBeDefined();
    expect(s.started.value).toEqual(s.host_.value);
    expect(s.host_.value!.cosmetics).toEqual([HOST_COS, GUEST_COS]);
    expect(s.host_.value!.rules).toEqual(RULES);
  });

  it('AC-2: differing builds reject on both sides and no start is sent', async () => {
    const s = setup({ hostBuild: 'aaa', guestBuild: 'bbb' });
    await s.pump();
    expect(s.preview.error).toMatchObject({ reason: 'version' });
    expect(s.host_.error).toMatchObject({ reason: 'version' });
    expect(() => s.host.start()).toThrow();
    await s.pump(5);
    expect(s.sent.some(m => m.t === 'start')).toBe(false);
  });

  const bad: [string, (m: Extract<NetMsg, { t: 'hello' }>) => unknown][] = [
    ['setsMode 2', m => ({ ...m, rules: { ...m.rules, setsMode: 2 } })],
    ['gravity NaN', m => ({ ...m, rules: { ...m.rules, custom: { ...m.rules.custom, gravity: NaN } } })],
    ['points 1000', m => ({ ...m, rules: { ...m.rules, custom: { ...m.rules.custom, points: 1000 } } })],
    ['40-char name', m => ({ ...m, cosmetics: { ...m.cosmetics, name: 'x'.repeat(40) } })],
    ['parts as number', m => ({ ...m, cosmetics: { ...m.cosmetics, skin: { id: 'bumps', parts: 5 } } })],
    ['mode bot', m => ({ ...m, rules: { ...m.rules, mode: 'bot' } })],
  ];
  for (const [label, mutate] of bad) {
    it(`AC-3: rejects invalid hello (${label}) without throwing`, async () => {
      const s = setup({ tamper: m => (m.t === 'hello' ? (mutate(m) as NetMsg) : m) });
      await s.pump();
      expect(s.preview.error).toMatchObject({ reason: 'invalid' });
      expect(s.host_.error).toMatchObject({ reason: 'invalid' });
    });
  }

  it('AC-4: 50 ms each way measures 100 ms rtt and sends delay 4', async () => {
    const s = setup();
    await s.pump();
    s.host.start();
    await s.pump(5);
    expect(s.sent.find(m => m.t === 'start')).toEqual({ t: 'start', delay: 4 });
    expect(s.started.value!.delay).toBe(4);
  });

  it('AC-5: duplicated messages leave the result unchanged', async () => {
    const plain = setup();
    await plain.pump();
    plain.host.start();
    await plain.pump(10);
    const dup = setup({ duplicate: 1 });
    await dup.pump(60);
    dup.host.start();
    await dup.pump(20);
    expect(dup.host_.value).toEqual(plain.host_.value);
    expect(dup.started.value).toEqual(plain.started.value);
    expect(dup.sent.filter(m => m.t === 'ping').length).toBe(5);
  });
});
