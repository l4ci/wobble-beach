import { describe, expect, it } from 'vitest';
import { CHALLENGE_RESERVATION_MS, CHALLENGE_SENDS_PER_MINUTE, CHALLENGE_TIMEOUT_MS, CUSTOM_DEFAULT, CUSTOM_FIELDS, CUSTOM_KEYS, encodeChallengeRules, exact, isPublicId, isStandardChallengeRulesCode, lit, PRESENCE_CONNECTIONS_MAX, PRESENCE_MAX_BYTES, PRESENCE_PING_MS, parsePresenceClientMsg, parsePresenceServerMsg, type ChallengeClientMsg, type ChallengeRules, type ChallengeServerMsg } from '@wobble/shared';
import { PRESENCE_CHANGES_PER_MINUTE, PRESENCE_GRACE_MS, PRESENCE_PASS_TTL_MS } from '../src/presence';
import { PRESENCE_CONNECTS_PER_MINUTE_PER_IP, PRESENCE_HELLO_MS, PRESENCE_MAX_BUFFERED_BYTES, PRESENCE_MESSAGES_PER_MINUTE, PRESENCE_PASSES_PER_HOUR, PRESENCE_PASSES_PER_MINUTE, PRESENCE_SETTINGS_PER_HOUR, PRESENCE_SETTINGS_PER_MINUTE, PRESENCE_SWEEP_MS } from '../src/routes/presence';

describe('challenge presence protocol', () => {
  it('round-trips own account notifications within the unchanged 256-byte cap', () => {
    const sizes: number[] = [];
    for (const state of ['offline', 'online', 'match'] as const) for (const showStatus of [false, true]) {
      const message = { t: 'self-state', state, showStatus };
      expect(parsePresenceServerMsg(JSON.stringify(message))).toEqual(message);
      sizes.push(Buffer.byteLength(JSON.stringify(message)));
      expect(parsePresenceClientMsg(JSON.stringify(message))).toBeNull();
    }
    expect(Math.max(...sizes)).toBe(55);
    expect(PRESENCE_MAX_BYTES).toBe(256);
    for (const invalid of [
      { t: 'self-state', state: 'busy', showStatus: true },
      { t: 'self-state', state: 'online', showStatus: 'true' },
      { t: 'self-state', state: 'online' },
      { t: 'self-state', showStatus: false },
    ]) expect(parsePresenceServerMsg(JSON.stringify(invalid))).toBeNull();
    // Legacy transports ignore parse-null messages; a future unknown reply remains non-dispatchable.
    expect(parsePresenceServerMsg(JSON.stringify({ t: 'future-self-state' }))).toBeNull();
  });

  it('keeps answers without `auto` valid for the new parser and an automatic decline within the cap', () => {
    // The answer validator before `auto`: exact keys, so an old server refuses the flag (a new client needs the server first).
    const oldAnswer = exact({ t: lit('challenge-answer'), id: (v): v is string => typeof v === 'string', accept: (v): v is boolean => typeof v === 'boolean' });
    const player = { t: 'challenge-answer', id: 'x'.repeat(64), accept: false };
    const auto = { ...player, auto: true };
    expect(oldAnswer(player)).toBe(true);
    expect(oldAnswer(auto)).toBe(false);
    expect(parsePresenceClientMsg(JSON.stringify(player))).toEqual(player);
    expect(parsePresenceClientMsg(JSON.stringify(auto))).toEqual(auto);
    for (const bad of [{ ...player, auto: false }, { ...player, auto: 'true' }, { ...player, other: true }]) expect(parsePresenceClientMsg(JSON.stringify(bad))).toBeNull();
    expect(Buffer.byteLength(JSON.stringify(auto))).toBeLessThanOrEqual(PRESENCE_MAX_BYTES);
  });

  it('parses a compact rule selection on a challenge send', () => {
    const message = { t: 'challenge-send', publicId: 'p'.repeat(22), rules: '1020102000200000000' };
    expect(parsePresenceClientMsg(JSON.stringify(message))).toEqual(message);
  });

  it('keeps new Standard sends readable by the frozen T1 request shape and T1 offers readable by the new parser', () => {
    // T1's exact challenge-send validator, pinned to 51ae0eff7 (no rules field).
    const t1Send = exact({ t: lit('challenge-send'), publicId: isPublicId });
    const send = { t: 'challenge-send', publicId: 'p'.repeat(22) };
    expect(t1Send(JSON.parse(JSON.stringify(send)))).toBe(true);
    expect(parsePresenceClientMsg(JSON.stringify(send))).toEqual(send);
    const standard = encodeChallengeRules({ custom: CUSTOM_DEFAULT, turbo: false, setsMode: 1 });
    expect(isStandardChallengeRulesCode(standard)).toBe(true);
    expect(t1Send({ ...send, rules: standard })).toBe(false);
    const offer = { t: 'challenge-offer', id: 'legacy', publicId: 'p'.repeat(22), expiresAt: 20_000, serverTime: 0 };
    expect(parsePresenceServerMsg(JSON.stringify(offer))).toEqual(offer);
    expect(parsePresenceServerMsg(JSON.stringify(offer))).not.toHaveProperty('rules');
    for (const invalid of [undefined, null, '', '2' + '0'.repeat(18), {}]) expect(isStandardChallengeRulesCode(invalid)).toBe(false);
    for (const choice of [
      { custom: CUSTOM_DEFAULT, turbo: true, setsMode: 1 },
      { custom: CUSTOM_DEFAULT, turbo: false, setsMode: 3 },
      { custom: { ...CUSTOM_DEFAULT, on: true }, turbo: false, setsMode: 1 },
      { custom: { ...CUSTOM_DEFAULT, speed: 1.5 }, turbo: false, setsMode: 1 },
    ]) expect(isStandardChallengeRulesCode(encodeChallengeRules(choice))).toBe(false);
  });

  it('round-trips legacy standard-rule variants with maximum envelopes at 201 bytes', () => {
    const id = 'i'.repeat(64), publicId = 'p'.repeat(22), expiresAt = Number.MAX_SAFE_INTEGER, serverTime = Number.MAX_SAFE_INTEGER;
    const clients: ChallengeClientMsg[] = [{ t: 'challenge-send', publicId }, { t: 'challenge-answer', id, accept: false }, { t: 'challenge-cancel', id }];
    const servers: ChallengeServerMsg[] = [
      { t: 'challenge-pending', id, publicId, expiresAt, serverTime },
      { t: 'challenge-offer', id, publicId, expiresAt, serverTime },
      { t: 'challenge-accepted', id, code: 'ABCD', role: 'guest', seat: 's'.repeat(64) },
      ...(['declined', 'no-answer', 'offline', 'busy', 'cancelled', 'unavailable'] as const).map(reason => ({ t: 'challenge-ended' as const, id, reason })),
      ...(['unavailable', 'pending', 'rate-limited', 'busy'] as const).map(reason => ({ t: 'challenge-error' as const, reason })),
    ];
    for (const msg of clients) expect(parsePresenceClientMsg(JSON.stringify(msg))).toEqual(msg);
    for (const msg of servers) expect(parsePresenceServerMsg(JSON.stringify(msg))).toEqual(msg);
    expect(Math.max(...[...clients, ...servers].map(msg => Buffer.byteLength(JSON.stringify(msg))))).toBe(201);
    expect([CHALLENGE_TIMEOUT_MS, CHALLENGE_SENDS_PER_MINUTE, CHALLENGE_RESERVATION_MS]).toEqual([20_000, 5, 60_000]);
  });

  it('round-trips every legal field choice and simultaneous extremes in maximum compact envelopes', () => {
    const selections: ChallengeRules[] = [];
    for (const turbo of [false, true]) for (const setsMode of [1, 3, 5] as const) for (const on of [false, true]) {
      for (const key of CUSTOM_KEYS) for (const choice of CUSTOM_FIELDS[key].choices) selections.push({ custom: { ...CUSTOM_DEFAULT, on, [key]: choice }, turbo, setsMode });
      const custom = { ...CUSTOM_DEFAULT, on };
      for (const key of CUSTOM_KEYS) Object.assign(custom, { [key]: CUSTOM_FIELDS[key].choices.at(-1) });
      selections.push({ custom, turbo, setsMode });
    }
    for (const selection of selections) {
      const rules = encodeChallengeRules(selection);
      expect(rules).not.toBeNull();
      if (rules === null) throw new Error('legal selection failed to encode');
      const offer = { t: 'challenge-offer', id: 'i'.repeat(64), publicId: 'p'.repeat(22), expiresAt: Number.MAX_SAFE_INTEGER, serverTime: Number.MAX_SAFE_INTEGER, rules };
      const send = { t: 'challenge-send', publicId: offer.publicId, rules };
      expect(parsePresenceClientMsg(JSON.stringify(send))).toEqual(send);
      expect(parsePresenceServerMsg(JSON.stringify(offer))).toEqual(offer);
      expect(Buffer.byteLength(JSON.stringify(send))).toBe(88);
      expect(Buffer.byteLength(JSON.stringify(offer))).toBe(220);
      expect(Buffer.byteLength(JSON.stringify(offer))).toBeLessThanOrEqual(PRESENCE_MAX_BYTES);
    }
    const rules = encodeChallengeRules(selections.at(-1))!;
    const offer = { t: 'challenge-offer', id: 'i'.repeat(64), publicId: 'p'.repeat(22), expiresAt: Number.MAX_SAFE_INTEGER, serverTime: Number.MAX_SAFE_INTEGER, rules };
    const send = { t: 'challenge-send', publicId: offer.publicId, rules };
    for (const bad of ['', 'custom', rules + '0', '2' + rules.slice(1), '1' + 'z'.repeat(18), {}, null, 1, 'é'.repeat(19)]) {
      expect(parsePresenceClientMsg(JSON.stringify({ ...send, rules: bad }))).toBeNull();
      expect(parsePresenceServerMsg(JSON.stringify({ ...offer, rules: bad }))).toBeNull();
    }
  });

  it('rejects invalid public IDs, malformed answers, rule fields, unknown tags and oversized data', () => {
    for (const message of [
      { t: 'challenge-send', publicId: 'bad' },
      { t: 'challenge-send', publicId: 'p'.repeat(22), rules: 'custom' },
      { t: 'challenge-answer', id: 'x', accept: 1 },
      { t: 'challenge-answer', id: 'é'.repeat(64), accept: true },
      { t: 'challenge-cancel', id: '' },
      { t: 'challenge-cancel', id: 'x'.repeat(65) },
      { t: 'challenge-bogus' },
    ]) expect(parsePresenceClientMsg(JSON.stringify(message))).toBeNull();
    expect(parsePresenceClientMsg(' '.repeat(257))).toBeNull();
    expect(parsePresenceServerMsg(JSON.stringify({ t: 'challenge-accepted', id: 'x', code: 'ABCD', role: 'guest', seat: 'é'.repeat(64) }))).toBeNull();
  });

  it('leaves every pre-existing presence limit unchanged', () => {
    expect([PRESENCE_MAX_BYTES, PRESENCE_MESSAGES_PER_MINUTE, PRESENCE_MESSAGES_PER_MINUTE * PRESENCE_MAX_BYTES]).toEqual([256, 60, 15_360]);
    expect([PRESENCE_CONNECTIONS_MAX, PRESENCE_CHANGES_PER_MINUTE, PRESENCE_CONNECTS_PER_MINUTE_PER_IP]).toEqual([5, 20, 30]);
    expect([PRESENCE_PASSES_PER_MINUTE, PRESENCE_PASSES_PER_HOUR, PRESENCE_SETTINGS_PER_MINUTE, PRESENCE_SETTINGS_PER_HOUR]).toEqual([10, 300, 10, 120]);
    expect([PRESENCE_PING_MS, PRESENCE_GRACE_MS, PRESENCE_PASS_TTL_MS, PRESENCE_SWEEP_MS, PRESENCE_HELLO_MS, PRESENCE_MAX_BUFFERED_BYTES]).toEqual([10_000, 15_000, 60_000, 1_000, 10_000, 16_384]);
  });
});
