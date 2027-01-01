import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, CUSTOM_FIELDS, CUSTOM_KEYS, decodeChallengeRules, decodeTeamChallenge, encodeChallengeRules, encodeTeamChallenge, isChallengeRulesCode, isChallengeSendCode, type ChallengeRules } from '@wobble/shared/protocol';

const standard = (): ChallengeRules => ({ custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 });
const roundtrip = (rules: ChallengeRules) => {
  const code = encodeChallengeRules(rules);
  const extended = rules.custom.arena !== 0 || rules.custom.daytime !== 0;
  expect(code).toMatch(extended ? /^2[0-9a-z]{20}$/ : /^1[0-9a-z]{18}$/);
  expect(Buffer.byteLength(code!)).toBe(extended ? 21 : 19);
  expect(isChallengeRulesCode(code)).toBe(true);
  expect(decodeChallengeRules(code)).toEqual(rules);
};

describe('compact challenge rules', () => {
  it('pins version 1 field order and the standard code', () => {
    expect(CUSTOM_KEYS).toEqual(['speed', 'sets', 'points', 'deuce', 'gravity', 'ball', 'touches', 'net', 'bounce', 'blob', 'golden', 'time', 'catchup', 'speedup', 'jump', 'arena', 'daytime']);
    expect(encodeChallengeRules(standard())).toBe('1000102000200000000');
    expect(encodeChallengeRules({ mode: 'online', ...standard() })).toBe(encodeChallengeRules(standard()));
  });

  it('keeps the gravity index when Moon changed from 0.55 to 0.7 (#2492): code and index stay valid, the value is the current one', () => {
    expect(CUSTOM_FIELDS.gravity.choices).toEqual([1, 0.7, 1.4]);
    const code = encodeChallengeRules({ ...standard(), custom: { ...CUSTOM_DEFAULT, on: true, gravity: 0.7 } })!;
    expect(code[4 + CUSTOM_KEYS.indexOf('gravity')]).toBe('1');
    expect(decodeChallengeRules(code)?.custom.gravity).toBe(0.7);
    // The retired value has no code of its own: a client cannot encode it any more.
    expect(encodeChallengeRules({ ...standard(), custom: { ...CUSTOM_DEFAULT, on: true, gravity: 0.55 } })).toBeNull();
  });

  it('round-trips every allowed choice with every top-level modifier combination', () => {
    for (const turbo of [false, true]) for (const setsMode of [1, 3, 5] as const) for (const on of [false, true]) {
      for (const key of CUSTOM_KEYS) for (const choice of CUSTOM_FIELDS[key].choices) {
        roundtrip({ custom: { ...CUSTOM_DEFAULT, on, [key]: choice }, turbo, setsMode });
      }
    }
  });

  it('round-trips pairwise field combinations and simultaneous extreme indices', () => {
    for (let a = 0; a < CUSTOM_KEYS.length; a++) for (let b = a + 1; b < CUSTOM_KEYS.length; b++) {
      const x = CUSTOM_KEYS[a]!, y = CUSTOM_KEYS[b]!;
      for (const vx of CUSTOM_FIELDS[x].choices) for (const vy of CUSTOM_FIELDS[y].choices) roundtrip({ ...standard(), custom: { ...CUSTOM_DEFAULT, on: true, [x]: vx, [y]: vy } });
    }
    const custom = { ...CUSTOM_DEFAULT, on: true };
    for (const k of CUSTOM_KEYS) Object.assign(custom, { [k]: CUSTOM_FIELDS[k].choices.at(-1) });
    roundtrip({ custom, turbo: true, setsMode: 5 });
  });

  it('refuses malformed codes, Unicode, unsupported versions and out-of-range indices', () => {
    const good = encodeChallengeRules(standard())!;
    for (const value of [undefined, null, false, 1, {}, [], new String(good), '', good.slice(1), good + '0', '2' + good.slice(1), '1３' + good.slice(2), good.slice(0, -1) + '\n']) {
      expect(decodeChallengeRules(value)).toBeNull();
      expect(isChallengeRulesCode(value)).toBe(false);
    }
    for (let i = 1; i < good.length; i++) {
      for (const invalid of ['z', 'A', 'é', '-', ' ']) expect(decodeChallengeRules(good.slice(0, i) + invalid + good.slice(i + 1))).toBeNull();
    }
  });

  it('validates untrusted object values without coercion or missing-field defaults', () => {
    for (const value of [undefined, null, false, 1, [], {}, { ...standard(), custom: [] }, { ...standard(), custom: null }, { ...standard(), turbo: 1 }, { ...standard(), setsMode: '1' }, { ...standard(), setsMode: 2 }]) expect(encodeChallengeRules(value)).toBeNull();
    for (const k of ['on', ...CUSTOM_KEYS]) {
      const custom: Record<string, unknown> = { ...CUSTOM_DEFAULT };
      delete custom[k];
      expect(encodeChallengeRules({ ...standard(), custom })).toBeNull();
      for (const v of [null, {}, [], '1', NaN, Infinity, -Infinity, -0]) expect(encodeChallengeRules({ ...standard(), custom: { ...CUSTOM_DEFAULT, [k]: v } })).toBeNull();
    }
  });

  it('fails closed if a future allowlist cannot fit one base36 character', () => {
    // This test deliberately mutates and restores the allowlist to exercise the fail-closed limit.
    const choices = CUSTOM_FIELDS.speed.choices as unknown as number[];
    const original = [...choices];
    const code = encodeChallengeRules(standard())!;
    try {
      choices.push(...Array.from({ length: 37 }, (_, i) => i + 2));
      expect(encodeChallengeRules(standard())).toBeNull();
      expect(decodeChallengeRules(code)).toBeNull();
    } finally { choices.splice(0, choices.length, ...original); }
  });
});

describe('3248 two against two', () => {
  it('carries the places of host and guest and the level of the bots', () => {
    expect(encodeTeamChallenge({ seats: [2, 0], level: 1 })).toBe('3201');
    for (const host of [0, 1, 2, 3]) for (const guest of [0, 1, 2, 3]) for (const level of [0, 1, 2]) {
      const line = { seats: [host, guest] as const, level };
      if (host === guest) expect(encodeTeamChallenge(line)).toBeNull();
      else expect(decodeTeamChallenge(encodeTeamChallenge(line))).toEqual(line);
    }
    for (const bad of ['', '3', '320', '32011', '3221', '3401', '3203', '4201', ' 3201', 3201, null]) expect(decodeTeamChallenge(bad), String(bad)).toBeNull();
  });

  it('is a code of a challenge only: a tournament and an older game refuse it', () => {
    expect(isChallengeRulesCode('3201')).toBe(false);
    expect(decodeChallengeRules('3201')).toBeNull();
    expect(isChallengeSendCode('3201')).toBe(true);
    expect(isChallengeSendCode(encodeChallengeRules(standard()))).toBe(true);
  });
});
