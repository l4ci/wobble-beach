import { describe, expect, it } from 'vitest';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { delayFor, guestHandshake, hostHandshake, type HandshakeGuest, type HandshakeHost } from '../../../src/net/handshake';
import type { Cosmetics, NetMsg } from '../../../src/net/protocol';
import { HandshakeError } from '../../../src/net/connect-error';
import { inviteHash } from '../../../src/net/invite';
import { fakeLink, type FakeLink } from './fake-channel';

const TICK = 1000 / 60;
const HOST_COS: Cosmetics = { name: 'Hosti', color: '#ff7a1a', skin: { id: 'bumps', parts: ['hat'] }, ball: 'ball:logo', country: 'XX', level: null };
const GUEST_COS: Cosmetics = { name: 'Gasti', color: '#2f8cff', skin: { id: 'stripes', parts: [] }, ball: 'ball:logo', country: 'XX', level: null };
const RULES: RuleInputs = { mode: 'online', custom: { ...CUSTOM_DEFAULT, on: true, points: 10, touches: 2 }, turbo: false, setsMode: 3 };

/** One link tick is 50 ms of fake time, so latency 1 means 50 ms each way. */
function setup(opts: { rules?: RuleInputs; ball?: Cosmetics['ball']; hostBuild?: string; guestBuild?: string; duplicate?: number; tamper?: (m: NetMsg) => NetMsg; invite?: string; guestProfileId?: string; expectRules?: RuleInputs; spectators?: 'friends' | 'none' } = {}) {
  const link: FakeLink = fakeLink({ seed: 7, minLatency: 1, maxLatency: 1, jitter: 0, duplicate: opts.duplicate ?? 0, tamper: opts.tamper ? (m, from) => (from === 0 ? opts.tamper!(m) : m) : undefined });
  let clock = 0;
  const sent: NetMsg[] = [];
  const spy = (c: typeof link.ends[0]) => ({ ...c, send: (m: NetMsg) => { sent.push(m); c.send(m); } });
  const host: HandshakeHost = hostHandshake({ channel: spy(link.ends[0]), build: opts.hostBuild ?? 'aaa', rules: opts.rules ?? RULES, seed: 12345, daytime: 'dusk', seasons: ['winter'], cosmetics: { ...HOST_COS, ball: opts.ball ?? HOST_COS.ball }, now: () => clock, tickMs: TICK, invite: opts.invite, spectators: opts.spectators });
  const guest: HandshakeGuest = guestHandshake({ channel: link.ends[1], build: opts.guestBuild ?? 'aaa', cosmetics: GUEST_COS, linkJoin: opts.guestProfileId ? { profileId: opts.guestProfileId } : undefined, expectRules: opts.expectRules });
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
  it('maps rtt to frames, clamped to 2..4', () => {
    expect(delayFor(100, TICK)).toBe(4);
    expect(delayFor(0, TICK)).toBe(2);
    expect(delayFor(1000, TICK)).toBe(4);
  });
});

describe('handshake', () => {
  it('agrees on regular Best of 5 and previews the guest summary before starting', async () => {
    const rules: RuleInputs = { ...RULES, setsMode: 5, custom: { ...CUSTOM_DEFAULT } };
    const s = setup({ rules });
    await s.pump();
    expect(s.preview.value?.rules).toEqual(rules);
    s.host.start(); await s.pump(5);
    expect(s.started.value).toEqual(s.host_.value);
    expect(s.started.value?.rules).toEqual(rules);
  });
  it('273 negotiates distinct balls unchanged in canonical host/guest order', async () => {
    const s = setup({ ball: 'ball:earth' });
    await s.pump();
    expect(s.preview.value?.host.ball).toBe('ball:earth');
    expect(s.host_.value?.cosmetics.map(c => c.ball)).toEqual(['ball:earth', 'ball:logo']);
    s.host.start(); await s.pump(5);
    expect(s.started.value).toEqual(s.host_.value);
    expect(s.started.value?.cosmetics.map(c => c.ball)).toEqual(['ball:earth', 'ball:logo']);
  });

  it('AC-1: guest previews host rules before start; both sides end with the same result', async () => {
    const s = setup();
    await s.pump();
    expect(s.preview.value).toEqual({ rules: RULES, seed: 12345, daytime: 'dusk', seasons: ['winter'], host: HOST_COS });
    expect(s.started.done).toBe(false);
    expect(s.host_.done).toBe(true);
    s.host.start();
    await s.pump(5);
    expect(s.started.value).toBeDefined();
    expect(s.started.value).toEqual(s.host_.value);
    expect(s.host_.value!.cosmetics).toEqual([HOST_COS, GUEST_COS]);
    expect(s.host_.value!.rules).toEqual(RULES);
  });

  it('2895 tells the guest who may watch; what is not one of the two counts as not said', async () => {
    const s = setup({ spectators: 'none' }); await s.pump();
    expect(s.preview.value?.spectators).toBe('none');
    expect(s.preview.value?.rules, 'it is no rule').toEqual(RULES);
    const odd = setup({ spectators: 'none', tamper: m => (m.t === 'hello' ? { ...m, spectators: 'everybody' as never } : m) }); await odd.pump();
    expect(odd.preview.value).toEqual({ rules: RULES, seed: 12345, daytime: 'dusk', seasons: ['winter'], host: HOST_COS });
  });

  it('both sides end with the host\'s daytime and seasons', async () => {
    const s = setup();
    await s.pump(); s.host.start(); await s.pump(5);
    expect(s.started.value).toMatchObject({ daytime: 'dusk', seasons: ['winter'] });
    expect(s.host_.value).toMatchObject({ daytime: 'dusk', seasons: ['winter'] });
  });
  it('carries a theme week of the host to the guest (#2950)', async () => {
    const s = setup({ tamper: m => (m.t === 'hello' ? { ...m, seasons: ['weekFairy'] } as NetMsg : m) });
    await s.pump(); s.host.start(); await s.pump(5);
    expect(s.started.value).toMatchObject({ seasons: ['weekFairy'] });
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

  it('an other-build hello with a changed shape still gets reject version, not a timeout', async () => {
    const s = setup({ hostBuild: 'aaa', guestBuild: 'bbb', tamper: m => (m.t === 'hello' ? ({ t: 'hello', build: 'aaa', rules: 'v2-rules', extra: [1] } as unknown as NetMsg) : m) });
    await s.pump();
    expect(s.preview.error).toMatchObject({ reason: 'version' });
    expect(s.host_.error).toMatchObject({ reason: 'version' });
  });
  it('a start with a fractional delay is rejected as invalid, not left to time out', async () => {
    const s = setup({ tamper: m => (m.t === 'start' ? { ...m, delay: 2.5 } : m) });
    await s.pump(); s.host.start(); await s.pump(5);
    expect(s.started.error).toMatchObject({ reason: 'invalid' });
  });

  const bad: [string, (m: Extract<NetMsg, { t: 'hello' }>) => unknown][] = [
    ['setsMode 7', m => ({ ...m, rules: { ...m.rules, setsMode: 7 } })],
    ['setsMode string', m => ({ ...m, rules: { ...m.rules, setsMode: '5' } })],
    ['setsMode 2', m => ({ ...m, rules: { ...m.rules, setsMode: 2 } })],
    ['gravity NaN', m => ({ ...m, rules: { ...m.rules, custom: { ...m.rules.custom, gravity: NaN } } })],
    ['points 1000', m => ({ ...m, rules: { ...m.rules, custom: { ...m.rules.custom, points: 1000 } } })],
    ['40-char name', m => ({ ...m, cosmetics: { ...m.cosmetics, name: 'x'.repeat(40) } })],
    ['parts as number', m => ({ ...m, cosmetics: { ...m.cosmetics, skin: { id: 'bumps', parts: 5 } } })],
    ['unknown ball', m => ({ ...m, cosmetics: { ...m.cosmetics, ball: 'ball:unknown' } })],
    ['missing ball', m => ({ ...m, cosmetics: { ...m.cosmetics, ball: undefined } })],
    ['mode bot', m => ({ ...m, rules: { ...m.rules, mode: 'bot' } })],
    ['a Bonus Run (#2976)', m => ({ ...m, rules: { ...m.rules, run: { v: 1, step: 1, picks: [] } } })],
    ['missing daytime', m => ({ ...m, daytime: undefined })],
    ['unknown daytime', m => ({ ...m, daytime: 'teatime' })],
    ['missing seasons', m => ({ ...m, seasons: undefined })],
    ['unknown season', m => ({ ...m, seasons: ['monsoon'] })],
    ['repeated season', m => ({ ...m, seasons: ['winter', 'winter'] })],
    ['seasons as string', m => ({ ...m, seasons: 'winter' })],
  ];
  for (const [label, mutate] of bad) {
    it(`AC-3: rejects invalid hello (${label}) without throwing`, async () => {
      const s = setup({ tamper: m => (m.t === 'hello' ? (mutate(m) as NetMsg) : m) });
      await s.pump();
      expect(s.preview.error).toMatchObject({ reason: 'invalid' });
      expect(s.host_.error).toMatchObject({ reason: 'invalid' });
    });
  }

  describe('expected rules (quick match, rematch)', () => {
    const QUICK: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };
    it('accepts matching rules and starts as before', async () => {
      const s = setup({ rules: QUICK, expectRules: { ...QUICK, custom: { ...QUICK.custom } } });
      await s.pump(); s.host.start(); await s.pump(5);
      expect(s.started.value?.rules).toEqual(QUICK);
    });
    for (const [label, rules] of [
      ['turbo', { ...QUICK, turbo: true }],
      ['best of 5', { ...QUICK, setsMode: 5 }],
      ['custom on', { ...QUICK, custom: { ...QUICK.custom, on: true } }],
      ['custom points', { ...QUICK, custom: { ...QUICK.custom, points: 21 } }],
    ] as [string, RuleInputs][]) {
      it(`rejects ${label} as invalid`, async () => {
        const s = setup({ rules, expectRules: QUICK });
        await s.pump();
        expect(s.preview.error).toMatchObject({ reason: 'invalid' });
        expect(s.host_.error).toMatchObject({ reason: 'invalid' });
      });
    }
    it.each([1, MOVES_STANDARD, { ...MOVES_STANDARD, crouchHeight: 0.4 }] as const)('carries the playtest moves (#2982) with the numbers of the host (#3063): %j', async moves => {
      const s = setup({ rules: { ...QUICK, moves }, expectRules: { ...QUICK, moves } });
      await s.pump(); s.host.start(); await s.pump(5);
      expect(s.started.value?.rules).toEqual({ ...QUICK, moves });
    });
    it('refuses moves this build does not play and numbers outside their range (#2982, #3063)', async () => {
      for (const moves of [0, 2, '1', null, { v: 2 }, { ...MOVES_STANDARD, v: 3 }, { ...MOVES_STANDARD, diveLength: 9999 }, { ...MOVES_STANDARD, more: 1 }]) {
        const bad = setup({ rules: QUICK, tamper: m => (m.t === 'hello' ? { ...m, rules: { ...m.rules, moves } } as NetMsg : m) });
        await bad.pump();
        expect(bad.preview.error, JSON.stringify(moves)).toMatchObject({ reason: 'invalid' });
      }
    });
    it('a playtest and a normal quick match refuse each other (#2982)', async () => {
      for (const [rules, expectRules] of [[{ ...QUICK, moves: 1 }, QUICK], [QUICK, { ...QUICK, moves: 1 }]] as const) {
        const s = setup({ rules, expectRules });
        await s.pump();
        expect(s.preview.error).toMatchObject({ reason: 'invalid' });
      }
    });
    it('a normal hello has no field for the moves (#2982)', async () => {
      const sent: NetMsg[] = [], s = setup({ rules: QUICK, tamper: m => { sent.push(m); return m; } });
      await s.pump();
      expect(JSON.stringify(sent.find(m => m.t === 'hello'))).not.toContain('moves');
    });
    it('without expectRules a custom-rule room is unaffected', async () => {
      const s = setup();
      await s.pump();
      expect(s.preview.value?.rules).toEqual(RULES);
    });
  });

  it('AC-4: 50 ms each way measures 100 ms rtt and sends delay 4', async () => {
    const s = setup();
    await s.pump();
    s.host.start();
    await s.pump(5);
    expect(s.sent.find(m => m.t === 'start')).toEqual({ t: 'start', delay: 4, maxPredictionTicks: 8 });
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

  it('close() before hello rejects both sides with closed and blocks start', async () => {
    const link = fakeLink({ seed: 1, minLatency: 1, maxLatency: 1, jitter: 0, duplicate: 0 });
    const host = hostHandshake({ channel: link.ends[0], build: 'aaa', rules: RULES, seed: 1, daytime: 'dusk', seasons: ['winter'], cosmetics: HOST_COS, now: () => 0, tickMs: TICK });
    const guest = guestHandshake({ channel: link.ends[1], build: 'aaa', cosmetics: GUEST_COS });
    host.close(); guest.close(); host.close(); guest.close();
    await expect(host.result).rejects.toMatchObject({ reason: 'closed' });
    await expect(guest.preview).rejects.toMatchObject({ reason: 'closed' });
    await expect(guest.started).rejects.toMatchObject({ reason: 'closed' });
    expect(() => host.start()).toThrow();
  });

  it('close() during rtt measurement rejects the host result and the guest started', async () => {
    const s = setup();
    await s.pump(3);
    expect(s.preview.done).toBe(true);
    expect(s.host_.done).toBe(false);
    s.host.close(); s.guest.close();
    await s.pump(1);
    expect(s.host_.error).toMatchObject({ reason: 'closed' });
    expect(s.started.error).toMatchObject({ reason: 'closed' });
    expect(s.preview.error).toBeUndefined();
    expect(() => s.host.start()).toThrow();
  });

  it('close() after readiness keeps the result but blocks start', async () => {
    const s = setup();
    await s.pump();
    expect(s.host_.done).toBe(true);
    s.host.close(); s.host.close();
    expect(() => s.host.start()).toThrow();
    await s.pump(5);
    expect(s.sent.some(m => m.t === 'start')).toBe(false);
    expect(s.host_.error).toBeUndefined();
    s.guest.close();
    await s.pump(1);
    expect(s.started.error).toMatchObject({ reason: 'closed' });
  });

  it('results come from the transmitted snapshot, not live inputs or the returned preview', async () => {
    const rules: RuleInputs = { ...RULES, custom: { ...RULES.custom } };
    const hostCos: Cosmetics = { name: 'Hosti', color: '#ff7a1a', skin: { id: 'bumps', parts: ['hat'] }, ball: 'ball:logo', country: 'XX', level: null };
    const guestCos: Cosmetics = { name: 'Gasti', color: '#2f8cff', skin: { id: 'stripes', parts: [] }, ball: 'ball:logo', country: 'XX', level: null };
    const opts = { channel: undefined as never, build: 'aaa', rules, seed: 12345, daytime: 'dusk' as const, seasons: ['winter' as const], cosmetics: hostCos, now: () => clock, tickMs: TICK };
    const link = fakeLink({ seed: 7, minLatency: 1, maxLatency: 1, jitter: 0, duplicate: 0 });
    let clock = 0;
    const host = hostHandshake({ ...opts, channel: link.ends[0] });
    const gOpts = { channel: link.ends[1], build: 'aaa', cosmetics: guestCos };
    const guest = guestHandshake(gOpts);
    const pump = async (n: number) => { for (let i = 0; i < n; i++) { clock += 50; link.advance(); await Promise.resolve(); await Promise.resolve(); } };
    await pump(2);
    const preview = await guest.preview;
    // mutate everything between phases
    rules.turbo = true; rules.custom.points = 20; opts.seed = 1; hostCos.ball = 'ball:swirl'; hostCos.name = 'Mutant'; hostCos.skin.parts.push('evil');
    guestCos.name = 'Mutant2'; guestCos.skin.parts.push('evil');
    preview.rules.turbo = true; preview.rules.custom.points = 99; preview.host.skin.parts.push('evil'); preview.host.ball = 'ball:earth'; guestCos.ball = 'ball:panels';
    await pump(40);
    host.start();
    await pump(5);
    const [h, g] = [await host.result, await guest.started];
    expect(g).toEqual(h);
    expect(h.rules).toEqual(RULES);
    expect(h.seed).toBe(12345);
    expect(h.cosmetics[0].ball).toBe('ball:logo');
    expect(h.cosmetics).toEqual([HOST_COS, GUEST_COS]);
  });
});

describe('260 negotiated timing budgets', () => {
  it.each([[.75, 2], [1, 3], [1.25, 3], [1.5, 4]])('uses speed %s and caps delay at four ticks', async (speed, expectedDelay) => {
    const link = fakeLink({ seed: 1, minLatency: 1, maxLatency: 1, jitter: 0 }); let now = 0;
    const rules = { ...RULES, custom: { ...RULES.custom, on: true, speed } };
    const host = hostHandshake({ channel: link.ends[0], build: 'b', rules, seed: 42, daytime: 'dusk', seasons: ['winter'], cosmetics: HOST_COS, now: () => now });
    const guest = guestHandshake({ channel: link.ends[1], build: 'b', cosmetics: GUEST_COS });
    expect(host.startDelayMs()).toBe(0);
    for (let n = 0; n < 25; n++) { now += 30; link.advance(); await Promise.resolve(); }
    const result = await host.result;
    expect(host.startDelayMs(), 'half the round trip of 60 ms, on this side only (#2925)').toBe(30);
    expect(result.delay, 'delay must use negotiated game tick duration and remain within 2..4').toBe(expectedDelay);
    expect(result.maxPredictionTicks).toBe(8);
    host.start(); for (let n = 0; n < 3; n++) link.advance();
    expect(await guest.started).toEqual(result); host.close(); guest.close();
  });
  it('never expands the local input buffer beyond four ticks', () => expect(delayFor(1000, TICK)).toBe(4));
});

it.each([undefined, 0, 7, 8.5, 9])('260 rejects invalid prediction limit %s', async limit => {
  const s = setup({ tamper: m => m.t === 'start' ? { ...m, maxPredictionTicks: limit as number } : m });
  await s.pump(); s.host.start(); await s.pump(5);
  expect(s.started.error).toMatchObject({ reason: 'invalid' });
});

describe('display metadata (country, level)', () => {
  const claim = (m: Cosmetics, over: Record<string, unknown>) => ({ ...m, ...over });
  it('parseCosmetics keeps valid metadata and degrades malformed values to neutral', async () => {
    const { parseCosmetics } = await import('../../../src/net/handshake');
    const ok = parseCosmetics(claim(HOST_COS, { country: 'AT', level: 12 }));
    expect([ok?.country, ok?.level]).toEqual(['AT', 12]);
    for (const level of [0, -3, 1.5, NaN, Infinity, '7', null, undefined, Number.MAX_SAFE_INTEGER + 2]) expect(parseCosmetics(claim(HOST_COS, { level }))?.level).toBeNull();
    for (const country of ['de', 'DEU', 'D', 7, null, undefined, '']) expect(parseCosmetics(claim(HOST_COS, { country }))?.country).toBe('XX');
    expect(parseCosmetics(claim(HOST_COS, { name: '' }))).toBeNull();   // required validation is unchanged
  });
  it('a peer without metadata still completes the handshake', async () => {
    const strip = (c: Cosmetics) => { const { country: _c, level: _l, ...rest } = c; return rest; };
    const s = setup({ tamper: m => (m.t === 'hello' ? { ...m, cosmetics: strip(m.cosmetics) as Cosmetics } : m) });
    await s.pump(); s.host.start(); await s.pump(5);
    expect(s.started.value!.cosmetics[0]).toMatchObject({ ball: 'ball:logo', country: 'XX', level: null });
  });
  it('metadata is a snapshot: later mutation of the source does not reach the result', async () => {
    const hostCos: Cosmetics = { ...HOST_COS, ball: 'ball:earth', country: 'DE', level: 4 };
    const link = fakeLink({ seed: 7, minLatency: 1, maxLatency: 1, jitter: 0, duplicate: 0 });
    let clock = 0;
    const host = hostHandshake({ channel: link.ends[0], build: 'aaa', rules: RULES, seed: 1, daytime: 'dusk', seasons: ['winter'], cosmetics: hostCos, now: () => clock, tickMs: TICK });
    const guest = guestHandshake({ channel: link.ends[1], build: 'aaa', cosmetics: { ...GUEST_COS, ball: 'ball:swirl', country: 'FR', level: 9 } });
    const pump = async (n: number) => { for (let i = 0; i < n; i++) { clock += 50; link.advance(); await Promise.resolve(); await Promise.resolve(); } };
    await pump(2); hostCos.country = 'US'; hostCos.level = 99;
    await pump(40); host.start(); await pump(5);
    const r = await guest.started;
    expect(r.cosmetics.map(c => [c.country, c.level])).toEqual([['DE', 4], ['FR', 9]]);
  });
  it('2365 carries each side\'s public id; a malformed one is dropped, the handshake still completes', async () => {
    const { parseCosmetics } = await import('../../../src/net/handshake');
    const hostId = 'HostHostHostHostHost_-', guestId = 'GuestGuestGuestGuest01';
    expect(parseCosmetics(claim(HOST_COS, { publicId: hostId }))?.publicId).toBe(hostId);
    for (const publicId of ['p@example.com', 'short', hostId + 'x', 7, null, ''])
      expect(parseCosmetics(claim(HOST_COS, { publicId }))).not.toHaveProperty('publicId');
    const link = fakeLink({ seed: 7, minLatency: 1, maxLatency: 1, jitter: 0, duplicate: 0 });
    let clock = 0;
    const host = hostHandshake({ channel: link.ends[0], build: 'aaa', rules: RULES, seed: 1, daytime: 'dusk', seasons: ['winter'], cosmetics: { ...HOST_COS, publicId: hostId }, now: () => clock, tickMs: TICK });
    const guest = guestHandshake({ channel: link.ends[1], build: 'aaa', cosmetics: { ...GUEST_COS, publicId: guestId } });
    const pump = async (n: number) => { for (let i = 0; i < n; i++) { clock += 50; link.advance(); await Promise.resolve(); await Promise.resolve(); } };
    await pump(40); host.start(); await pump(5);
    expect((await guest.started).cosmetics.map(c => c.publicId)).toEqual([hostId, guestId]);
  });
});

describe('the step before the welcome', () => {
  const shake = async (admit: () => Promise<void>) => {
    const link = fakeLink({ seed: 7, minLatency: 1, maxLatency: 1, jitter: 0, duplicate: 0 }), sent: NetMsg[] = [];
    const guest = guestHandshake({ channel: { ...link.ends[1], send: m => { sent.push(m); link.ends[1].send(m); } }, build: 'aaa', cosmetics: GUEST_COS, admit });
    const host = hostHandshake({ channel: link.ends[0], build: 'aaa', rules: RULES, seed: 1, daytime: 'dusk', seasons: [], cosmetics: HOST_COS, now: () => 0 });
    const ends = Promise.allSettled([guest.preview, host.result]);
    for (let i = 0; i < 20; i++) { link.advance(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }
    guest.close(); host.close();
    return { sent: sent.map(m => m.t), ends: (await ends).map(e => (e.status === 'rejected' ? (e.reason as HandshakeError).reason : 'ok')) };
  };
  it('refuses the match on both sides when it says that this device cannot play it (#2982)', async () => {
    expect(await shake(() => Promise.reject(new HandshakeError('invalid')))).toEqual({ sent: ['reject'], ends: ['invalid', 'invalid'] });
  });
  it('any other failure of it holds up nothing', async () => {
    const { sent, ends } = await shake(() => Promise.reject(new Error('no ticket')));
    expect([sent[0], ends[0]]).toEqual(['welcome', 'ok']);
  });
});

describe('link-join invite', () => {
  it('the host sends its token in hello; a link-joining guest answers with a hash, never the profile id', async () => {
    const s = setup({ invite: 'tok123', guestProfileId: 'guest01' });
    await s.pump();
    expect(s.sent.find(m => m.t === 'hello')).toMatchObject({ invite: 'tok123' });
    expect(s.host.linkJoin()).toBe(inviteHash('guest01', 'tok123'));
    expect(JSON.stringify(s.sent)).not.toContain('guest01');
  });
  it('a guest that did not come through the link sends nothing', async () => {
    const s = setup({ invite: 'tok123' });
    await s.pump();
    expect(s.host_.done).toBe(true);
    expect(s.host.linkJoin()).toBeNull();
  });
  it('the hash differs per host token and is stable per host', () => {
    expect(inviteHash('g', 'a')).toBe(inviteHash('g', 'a'));
    expect(inviteHash('g', 'a')).not.toBe(inviteHash('g', 'b'));
    expect(inviteHash('g', 'a')).not.toBe(inviteHash('h', 'a'));
  });
});
