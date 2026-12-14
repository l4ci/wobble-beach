import { describe, expect, it } from 'vitest';
import { loadTurnConfig } from '../src/config';

const turn = { urls: ['turn:relay.example:3478?transport=udp', 'turn:relay.example:3478?transport=tcp'], secret: 'a1b2c3d4e5f60718293a4b5c6d7e8f90A1B2C3D4E5F60718' };

describe('TURN configuration', () => {
  it('keeps the shared secret server-side and treats incomplete configuration as STUN only', () => {
    expect(loadTurnConfig({})).toEqual({ urls: [], secret: '' });
    expect(loadTurnConfig({ TURN_URLS: turn.urls.join(',') })).toEqual({ urls: [], secret: '' });
    expect(loadTurnConfig({ TURN_SECRET: turn.secret })).toEqual({ urls: [], secret: '' });
    expect(loadTurnConfig({ TURN_SECRET: turn.secret, TURN_URLS: ` ${turn.urls.join(', ')} ` })).toEqual(turn);
    expect(loadTurnConfig({ TURN_SECRET: turn.secret, TURN_URLS: 'turns:relay.example:5349?transport=tcp' }).urls)
      .toEqual(['turns:relay.example:5349?transport=tcp']);
  });

  it('rejects a supplied TURN_SECRET shorter than 32 hex characters or not hexadecimal, even without URLs', () => {
    const sentinel = 'deadbeefSENTINEL';
    const bad = ['a'.repeat(31), `${'a'.repeat(31)} `, ` ${'a'.repeat(32)}`, `${'a'.repeat(31)}g`, `${'a'.repeat(16)} ${'a'.repeat(16)}`, sentinel];
    for (const secret of bad) {
      for (const env of [{ TURN_SECRET: secret, TURN_URLS: turn.urls.join(',') }, { TURN_SECRET: secret }]) {
        let message = '';
        try { loadTurnConfig(env); } catch (error) { message = (error as Error).message; }
        expect(message).toMatch(/^TURN_SECRET must be at least 32 hexadecimal characters/);
        expect(message).not.toContain(secret.trim() || 'unreachable');
      }
    }
  });

  it('accepts 32 or more hex characters of either case and keeps the key untouched', () => {
    for (const secret of ['a'.repeat(32), 'A1b2'.repeat(16), turn.secret]) {
      expect(loadTurnConfig({ TURN_SECRET: secret, TURN_URLS: turn.urls[0] }).secret).toBe(secret);
      expect(loadTurnConfig({ TURN_SECRET: secret })).toEqual({ urls: [], secret: '' });
    }
  });

  it('treats an empty or absent TURN_SECRET as optional TURN off', () => {
    expect(loadTurnConfig({ TURN_SECRET: '', TURN_URLS: turn.urls[0] })).toEqual({ urls: [], secret: '' });
    expect(loadTurnConfig({ TURN_URLS: turn.urls[0] })).toEqual({ urls: [], secret: '' });
  });

  it('rejects malformed or unbounded enabled URLs without putting their contents in errors', () => {
    const bad = ['stun:relay.example', 'https://relay.example', 'turn:relay.example:65536', 'turn:relay.example:0',
      'turn:user:password@relay.example', 'turn:relay.example?secret=credential', 'turn:relay.example/path',
      'turn:relay.example,', Array(5).fill(turn.urls[0]).join(','), `turn:${'a'.repeat(129)}.example`];
    for (const urls of bad) {
      expect(() => loadTurnConfig({ TURN_SECRET: turn.secret, TURN_URLS: urls })).toThrow(/^TURN_URLS must contain/);
    }
  });
});
