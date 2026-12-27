import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const compose = readFileSync('deploy/docker-compose.yml', 'utf8');
const coturn = compose.slice(compose.indexOf('exec turnserver'), compose.indexOf('\n  db:\n'));

describe('our own STUN server (#2935)', () => {
  it('answers without a login, with the plain reply of coturn', () => {
    expect(coturn).toContain('--listening-port=3478');
    for (const flag of ['--secure-stun', '--no-stun', '--rfc5780', '--software-attribute', '--stun-backward-compatibility']) expect(coturn).not.toMatch(new RegExp(`${flag}(?![\\w-])`));
  });

  it('writes no player address to the log: coturn does so only with these options', () => {
    expect(coturn).not.toMatch(/ (?:--log-binding|--verbose|--Verbose|-v|-V)(?![\w-])/);
  });

  it('can be named in deploy/.env', () => {
    expect(compose).toContain('STUN_URLS: ${STUN_URLS:-}');
    expect(readFileSync('deploy/.env.example', 'utf8')).toMatch(/^# STUN_URLS=$/m);
  });

  it('is written nowhere in the client: the game server names it', () => {
    const files = globSync('src/**/*.ts');
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter(f => /['"`](?:stuns?|turns?):[\w.[]/i.test(readFileSync(f, 'utf8')))).toEqual([]);
  });
});
