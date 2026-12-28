import { describe, expect, it } from 'vitest';
import { loadAccountSaveLimits, DEFAULT_ACCOUNT_SAVE_LIMITS } from '../src/account-save-store';
import { loadAuthPolicy } from '../src/auth-config';
import { loadLimits, loadPoolConfig, loadPort, loadSignalBuildIds, loadTurnConfig, DEFAULT_LIMITS, DEFAULT_POOL_CONFIG } from '../src/config';
import { parseTrustProxy } from '../src/client-ip';
import { loadSmtpConfig } from '../src/mailer';

/**
 * docker-compose.yml passes optional settings as `NAME: ${NAME:-}`, so an unset operator value arrives as an
 * empty string. Every parser must treat it like an unset variable.
 */
function emptyFor(names: readonly string[]): Record<string, string> {
  return Object.fromEntries(names.map(n => [n, '']));
}

describe('empty environment values behave like unset', () => {
  it('limits, pool, port, build ids, turn', () => {
    expect(loadLimits(emptyFor(['SIGNAL_QUICK_KEYS', 'SIGNAL_QUICK_PER_IP', 'SIGNAL_SOCKETS_PER_IP', 'SIGNAL_SOCKETS_TOTAL', 'BODY_LIMIT_BYTES', 'MAX_DEVICES']))).toEqual(DEFAULT_LIMITS);
    expect(loadPoolConfig(emptyFor(['PG_POOL_MAX', 'PG_CONNECT_TIMEOUT_MS', 'PG_STATEMENT_TIMEOUT_MS', 'PG_LOCK_TIMEOUT_MS']))).toEqual(DEFAULT_POOL_CONFIG);
    expect(loadPort({ PORT: '' })).toBe(3000);
    expect(loadSignalBuildIds({ SIGNAL_BUILD_IDS: '' })).toBeUndefined();
    expect(loadTurnConfig({ TURN_URLS: '', TURN_SECRET: '', TURN_PROVIDER: '', CLOUDFLARE_TURN_KEY_ID: '', CLOUDFLARE_TURN_KEY_SECRET: '' })).toEqual({ urls: [], secret: '' });
    expect(parseTrustProxy('')).toBe(false);
  });

  it('account save limits', () => {
    expect(loadAccountSaveLimits(emptyFor(['ACCOUNT_MAX_DOCS', 'ACCOUNT_MAX_BYTES']))).toEqual(DEFAULT_ACCOUNT_SAVE_LIMITS);
  });

  it('auth policy', () => {
    const names = ['PUBLIC_ORIGIN', 'AUTH_LOGIN_TTL_MS', 'AUTH_IDLE_MS', 'AUTH_ABSOLUTE_MS', 'AUTH_REQUESTS_PER_IP', 'AUTH_REQUESTS_PER_ADDRESS', 'AUTH_CONFIRM_PER_IP',
      'AUTH_CONFIRM_PER_TOKEN', 'AUTH_MAIL_PER_IP_PER_HOUR', 'AUTH_MAIL_PER_IP_PER_DAY', 'AUTH_MAIL_PER_ADDRESS_PER_HOUR', 'AUTH_MAIL_PER_ADDRESS_PER_DAY',
      'AUTH_MAIL_GLOBAL_PER_HOUR', 'AUTH_MAIL_GLOBAL_PER_DAY', 'AUTH_MAIL_NEW_GLOBAL_PER_HOUR', 'AUTH_MAIL_NEW_GLOBAL_PER_DAY', 'AUTH_CONFIRM_RETRY_MS',
      'AUTH_SESSION_PER_IP', 'AUTH_SESSION_PER_SESSION', 'AUTH_SESSION_READS_PER_SESSION', 'AUTH_BUCKET_CAPACITY', 'AUTH_MAIL_ADDRESS_BUCKET_CAPACITY', 'AUTH_LOGIN_CODE_ATTEMPTS'];
    expect(loadAuthPolicy(emptyFor(names))).toEqual(loadAuthPolicy({}));
  });

  it('smtp: an empty host disables mail; empty port and secure fall back to the defaults', () => {
    expect(loadSmtpConfig(emptyFor(['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM']))).toBeUndefined();
    expect(loadSmtpConfig({ SMTP_HOST: 'smtp.example.invalid', SMTP_PORT: '', SMTP_SECURE: '', SMTP_USER: 'u', SMTP_PASS: 'p', SMTP_FROM: 'a@example.invalid' }))
      .toMatchObject({ port: 465, secure: true });
  });
});
