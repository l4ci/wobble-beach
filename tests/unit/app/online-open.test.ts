import { describe, expect, it } from 'vitest';
import { onlineOpen } from '../../../src/app/online-open';
import type { OnlineView } from '../../../src/config/online-view';

const view = (phase: OnlineView['phase'], conn: OnlineView['conn']['phase']) => ({ phase, conn: { phase: conn } as OnlineView['conn'] });
const idle = view('idle', 'idle');

describe('anything online is open (#3170)', () => {
  it('not in the menu, after a failed attempt or after a finished tournament', () => {
    expect(onlineOpen(idle, 'idle', 'new')).toBe(false);
    expect(onlineOpen(view('idle', 'failed'), 'declined', 'over')).toBe(false);
    expect(onlineOpen(idle, 'idle', 'ended')).toBe(false);
  });

  it('a waiting room or search, a connect, a match and its end screen', () => {
    for (const conn of ['waiting', 'connecting', 'found'] as const) expect(onlineOpen(view('idle', conn), 'idle', 'new'), conn).toBe(true);
    for (const phase of ['playing', 'paused-remote', 'reconnecting', 'ended'] as const) expect(onlineOpen(view(phase, 'idle'), 'idle', 'new'), phase).toBe(true);
  });

  it('a friend challenge or a tournament room', () => {
    expect(onlineOpen(idle, 'waiting', 'new')).toBe(true);
    expect(onlineOpen(idle, 'incoming', 'new')).toBe(true);
    expect(onlineOpen(idle, 'idle', 'room')).toBe(true);
    expect(onlineOpen(idle, 'idle', 'running')).toBe(true);
  });
});
