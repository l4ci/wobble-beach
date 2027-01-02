import { readFileSync } from 'node:fs';
import { PUSH_PLACES, type PushPath } from '@wobble/shared/protocol';
import { describe, expect, it, vi } from 'vitest';
import { parsePushTap, takePushTap } from '../../../../src/app/push/tap';

describe('push taps', () => {
  it('reads only the known paths', () => {
    for (const to of PUSH_PLACES) expect(parsePushTap(`#push=${to}`)).toEqual({ to });
    expect(parsePushTap('#push=tournament&room=ab_C-1')).toEqual({ to: 'tournament', room: 'ab_C-1' });
    for (const bad of ['', '#push=other', '#push=tournament', '#push=tournament&room=a/b', '#push=invite&x=1', '#/friends']) expect(parsePushTap(bad), bad).toBeNull();
  });
  // The server can only send a `PushPath` (type check); the worker is a static file with its own copy.
  it('lets the service worker open the same places as the game', () => {
    const worker = readFileSync('public/sw.js', 'utf8');
    const literal = /^const PATHS = \/(.*)\/;$/m.exec(worker)?.[1];
    const allowed = `^\\/(#push=((${PUSH_PLACES.join('|')})|tournament&room=[A-Za-z0-9_-]{1,64}))?$`;
    expect(literal).toBe(allowed);
    const sent: PushPath[] = ['/', ...PUSH_PLACES.map(to => `/#push=${to}` as const), '/#push=tournament&room=ab_C-1'];
    for (const path of sent) {
      expect(new RegExp(literal!).test(path), path).toBe(true);
      if (path !== '/') expect(parsePushTap(path.slice(1)), path).not.toBeNull();
    }
  });
  it('takes the tap out of the address and leaves another hash alone', () => {
    const replaceState = vi.fn();
    expect(takePushTap({ href: 'https://game.test/de/?wbsw=1#push=friends' }, { state: null, replaceState })).toEqual({ to: 'friends' });
    expect(replaceState).toHaveBeenCalledWith(null, '', 'https://game.test/de/?wbsw=1');
    replaceState.mockClear();
    expect(takePushTap({ href: 'https://game.test/#/friends' }, { state: null, replaceState })).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });
});
