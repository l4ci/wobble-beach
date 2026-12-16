import { describe, expect, it } from 'vitest';
import { CHALLENGE_RESERVATION_MS, CHALLENGE_SENDS_PER_MINUTE, CHALLENGE_TIMEOUT_MS, PRESENCE_CONNECTIONS_MAX, PRESENCE_MAX_BYTES, PRESENCE_PING_MS, parsePresenceClientMsg, parsePresenceServerMsg, type ChallengeClientMsg, type ChallengeServerMsg } from '@wobble/shared';
import { PRESENCE_CHANGES_PER_MINUTE, PRESENCE_GRACE_MS, PRESENCE_PASS_TTL_MS } from '../src/presence';
import { PRESENCE_CONNECTS_PER_MINUTE_PER_IP, PRESENCE_HELLO_MS, PRESENCE_MAX_BUFFERED_BYTES, PRESENCE_MESSAGES_PER_MINUTE, PRESENCE_PASSES_PER_HOUR, PRESENCE_PASSES_PER_MINUTE, PRESENCE_SETTINGS_PER_HOUR, PRESENCE_SETTINGS_PER_MINUTE, PRESENCE_SWEEP_MS } from '../src/routes/presence';

describe('challenge presence protocol', () => {
  it('round-trips standard-rule variants with maximum envelopes at 201 bytes', () => {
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
