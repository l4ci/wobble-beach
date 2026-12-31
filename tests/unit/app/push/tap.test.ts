import { describe, expect, it, vi } from 'vitest';
import { parsePushTap, takePushTap } from '../../../../src/app/push/tap';

describe('push taps', () => {
  it('reads only the known paths', () => {
    expect(parsePushTap('#push=invite')).toEqual({ to: 'invite' });
    expect(parsePushTap('#push=ready')).toEqual({ to: 'ready' });
    expect(parsePushTap('#push=friends')).toEqual({ to: 'friends' });
    for (const to of ['goals', 'season', 'news', 'playtest']) expect(parsePushTap(`#push=${to}`)).toEqual({ to });
    expect(parsePushTap('#push=tournament&room=ab_C-1')).toEqual({ to: 'tournament', room: 'ab_C-1' });
    for (const bad of ['', '#push=other', '#push=tournament', '#push=tournament&room=a/b', '#push=invite&x=1', '#/friends']) expect(parsePushTap(bad), bad).toBeNull();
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
