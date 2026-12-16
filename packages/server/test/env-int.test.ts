import { describe, expect, it } from 'vitest';
import { loadAccountSaveLimits } from '../src/account-save-store';
import { loadAuthPolicy } from '../src/auth-config';
import { loadLeaderboardConfig, loadLimits, loadPoolConfig, loadPort, loadReferralConfig } from '../src/config';
import { loadSmtpConfig } from '../src/mailer';

type Env = Readonly<Record<string, string | undefined>>;
type Row<T> = [keyof T, string, number, number, number, Env?];
function knobs<T>(load: (env: Env) => T, rows: Row<T>[], base: Env = {}) {
  return rows.map(([field, name, fallback, min, max, extra]) => ({
    name, fallback, min, max,
    read: (raw: string | undefined) => load({ ...base, ...extra, [name]: raw })[field],
  }));
}

// Literal expectations pin every public knob's defaults and bounds independently of its loader.
const cases = [
  ...knobs(env => ({ port: loadPort(env) }), [['port', 'PORT', 3000, 1, 65535]]),
  ...knobs(loadLimits, [
    ['bodyBytes', 'BODY_LIMIT_BYTES', 65536, 1, Infinity],
    ['maxDocsPerPush', 'MAX_DOCS_PER_PUSH', 200, 1, Infinity],
    ['requestsPerMinute', 'RATE_PER_MINUTE', 60, 1, Infinity],
    ['devicesPerHourPerIp', 'DEVICES_PER_HOUR_PER_IP', 10, 1, Infinity],
    ['signalConnectsPerMinutePerIp', 'SIGNAL_CONNECTS_PER_MINUTE_PER_IP', 20, 1, Infinity],
    ['signalMessagesPerMinute', 'SIGNAL_MESSAGES_PER_MINUTE', 300, 1, Infinity],
    ['signalBytesPerMinute', 'SIGNAL_BYTES_PER_MINUTE', 524288, 1, Infinity],
    ['signalMessagesPerMinutePerIp', 'SIGNAL_MESSAGES_PER_MINUTE_PER_IP', 1200, 1, Infinity],
    ['signalBytesPerMinutePerIp', 'SIGNAL_BYTES_PER_MINUTE_PER_IP', 2097152, 1, Infinity],
    ['signalJoinsPerMinute', 'SIGNAL_JOINS_PER_MINUTE', 10, 1, Infinity],
    ['signalJoinsPerMinutePerIp', 'SIGNAL_JOINS_PER_MINUTE_PER_IP', 30, 1, Infinity],
    ['previewPerMinutePerIp', 'PREVIEW_PER_MINUTE_PER_IP', 10, 1, Infinity],
    ['signalQuickKeys', 'SIGNAL_QUICK_KEYS', 64, 1, Infinity],
    ['signalQuickPerIp', 'SIGNAL_QUICK_PER_IP', 2, 1, Infinity],
    ['maxDocsPerDevice', 'MAX_DOCS_PER_DEVICE', 500, 1, Infinity],
    ['maxBytesPerDevice', 'MAX_BYTES_PER_DEVICE', 1048576, 1, Infinity],
    ['maxDevices', 'MAX_DEVICES', 50000, 1, Infinity],
    ['unusedDeviceDays', 'UNUSED_DEVICE_DAYS', 30, 1, Infinity],
    ['maxSharedBytes', 'MAX_SHARED_BYTES', 268435456, 1, Infinity],
    ['shareBytesPerDayPerIp', 'SHARE_BYTES_PER_DAY_PER_IP', 16777216, 1, Infinity],
    ['signalSocketsPerIp', 'SIGNAL_SOCKETS_PER_IP', 50, 1, Infinity],
    ['signalSocketsTotal', 'SIGNAL_SOCKETS_TOTAL', 2000, 1, Infinity],
  ]),
  ...knobs(loadPoolConfig, [
    ['max', 'PG_POOL_MAX', 10, 1, 9007199254740991],
    ['connectionTimeoutMs', 'PG_CONNECT_TIMEOUT_MS', 5000, 1, 9007199254740991],
    ['statementTimeoutMs', 'PG_STATEMENT_TIMEOUT_MS', 30000, 1, 9007199254740991],
    ['lockTimeoutMs', 'PG_LOCK_TIMEOUT_MS', 5000, 1, 9007199254740991],
  ]),
  ...knobs(loadLeaderboardConfig, [
    ['activeDays', 'LEADERBOARD_ACTIVE_DAYS', 30, 1, 9007199254740991],
    ['countryThreshold', 'LEADERBOARD_COUNTRY_THRESHOLD', 25, 0, 9007199254740991],
    ['continentThreshold', 'LEADERBOARD_CONTINENT_THRESHOLD', 25, 0, 9007199254740991],
  ]),
  ...knobs(loadReferralConfig, [
    ['gold', 'REFERRAL_GOLD', 200, 1, 9007199254740991],
    ['games', 'REFERRAL_GAMES', 3, 1, 9007199254740991],
    ['ttlDays', 'REFERRAL_TTL_DAYS', 30, 1, 9007199254740991],
  ]),
  ...knobs(loadAuthPolicy, [
    ['loginTtlMs', 'AUTH_LOGIN_TTL_MS', 900000, 1, 3600000],
    ['idleMs', 'AUTH_IDLE_MS', 604800000, 1, 2592000000],
    ['absoluteMs', 'AUTH_ABSOLUTE_MS', 2592000000, 1, 7776000000, { AUTH_IDLE_MS: '1' }],
    ['requestsPerIp', 'AUTH_REQUESTS_PER_IP', 10, 1, 1000],
    ['requestsPerAddress', 'AUTH_REQUESTS_PER_ADDRESS', 3, 1, 100],
    ['confirmPerIp', 'AUTH_CONFIRM_PER_IP', 30, 1, 1000],
    ['confirmPerToken', 'AUTH_CONFIRM_PER_TOKEN', 5, 1, 100],
    ['mailPerIpPerHour', 'AUTH_MAIL_PER_IP_PER_HOUR', 30, 1, 10000],
    ['mailPerIpPerDay', 'AUTH_MAIL_PER_IP_PER_DAY', 100, 1, 100000],
    ['mailPerAddressPerHour', 'AUTH_MAIL_PER_ADDRESS_PER_HOUR', 10, 1, 1000],
    ['mailPerAddressPerDay', 'AUTH_MAIL_PER_ADDRESS_PER_DAY', 20, 1, 10000],
    ['mailGlobalPerHour', 'AUTH_MAIL_GLOBAL_PER_HOUR', 500, 1, 1000000],
    ['mailGlobalPerDay', 'AUTH_MAIL_GLOBAL_PER_DAY', 2000, 1, 10000000],
    ['mailNewGlobalPerHour', 'AUTH_MAIL_NEW_GLOBAL_PER_HOUR', 500, 1, 1000000],
    ['mailNewGlobalPerDay', 'AUTH_MAIL_NEW_GLOBAL_PER_DAY', 2000, 1, 10000000],
    ['confirmRetryMs', 'AUTH_CONFIRM_RETRY_MS', 120000, 1, 600000],
    ['sessionPerIp', 'AUTH_SESSION_PER_IP', 120, 1, 10000],
    ['sessionPerSession', 'AUTH_SESSION_PER_SESSION', 60, 1, 10000],
    ['sessionReadsPerSession', 'AUTH_SESSION_READS_PER_SESSION', 360, 1, 10000],
    ['bucketCapacity', 'AUTH_BUCKET_CAPACITY', 10000, 1, 1000000],
    ['mailAddressBucketCapacity', 'AUTH_MAIL_ADDRESS_BUCKET_CAPACITY', 10000, 1, 1000000],
    ['loginCodeAttempts', 'AUTH_LOGIN_CODE_ATTEMPTS', 5, 1, 20],
  ]),
  ...knobs(loadAccountSaveLimits, [
    ['maxDocs', 'ACCOUNT_MAX_DOCS', 500, 1, 10000],
    ['maxBytes', 'ACCOUNT_MAX_BYTES', 1048576, 1, 3080192],
  ]),
  ...knobs(env => loadSmtpConfig(env)!, [['port', 'SMTP_PORT', 465, 1, 65535]], {
    SMTP_HOST: 'smtp.example.invalid', SMTP_USER: 'user', SMTP_PASS: 'password', SMTP_FROM: 'sender@example.invalid',
  }),
];

describe('server integer environment variables', () => {
  it.each(cases)('$name refuses exponent notation', ({ name, read }) => {
    expect(() => read('1e0')).toThrow(name);
  });

  describe.each(cases)('$name', ({ name, read, fallback, min, max }) => {
    it('keeps its default for unset and empty values', () => {
      expect(read(undefined)).toBe(fallback);
      expect(read('')).toBe(fallback);
    });

    it('accepts decimal digits, including leading zeroes', () => {
      for (const [raw, expected] of [['1', 1], ['0001', 1], ['0010', 10]] as const) {
        expect(read(raw), raw).toBe(expected);
      }
    });

    it('refuses the same non-decimal and malformed inputs', () => {
      for (const raw of ['1e3', '1e21', '0x10', '0b1', '0o1', '+1', '-1', '1.0', '1.5',
        ' 1', '1 ', ' ', '1\n', '\n1', '1\r\n', '1_000', '1abc', 'NaN', 'Infinity', '١', '１', '9'.repeat(309)]) {
        expect(() => read(raw), raw).toThrow(name);
      }
    });

    it('keeps its inclusive bounds', () => {
      expect(read(String(min))).toBe(min);
      expect(() => read(String(min - 1))).toThrow(name);
      if (max === Infinity) {
        // The general limits previously allowed finite integers beyond MAX_SAFE_INTEGER.
        expect(read('9007199254740992')).toBe(9007199254740992);
        expect(read('1000000000000000000000')).toBe(1e21);
      } else {
        expect(read(String(max))).toBe(max);
        expect(() => read(String(max + 1))).toThrow(name);
      }
    });

    it('names the variable without echoing its value', () => {
      const value = 'sensitive-env-value-2009';
      expect(() => read(value)).toThrow(name);
      expect(() => read(value)).not.toThrow(value);
    });
  });

  it('keeps the auth idle/absolute timeout constraint', () => {
    expect(() => loadAuthPolicy({ AUTH_IDLE_MS: '2', AUTH_ABSOLUTE_MS: '1' }))
      .toThrow('AUTH_IDLE_MS must not exceed AUTH_ABSOLUTE_MS');
  });

  it('ignores the SMTP port when mail is disabled', () => {
    expect(loadSmtpConfig({ SMTP_PORT: 'invalid' })).toBeUndefined();
  });
});
