import { describe, expect, it } from 'vitest';
import { menuBallVisible, rendersGameOver, isSameRoom, leavesRoomOnNavigation } from '../../../src/app/match-phase';

describe('menuBallVisible', () => {
  it('is true only in the menu phase on the main menu', () => {
    expect(menuBallVisible('menu', 'm-step1')).toBe(true);
    expect(menuBallVisible('play', 'm-step1')).toBe(false);
    expect(menuBallVisible('menu', 'm-step2')).toBe(false);
  });
});

describe('rendersGameOver', () => {
  it('is true only when the match is over', () => {
    expect(rendersGameOver('over')).toBe(true);
    expect(rendersGameOver('play')).toBe(false);
  });
});

describe('isSameRoom', () => {
  const conn = (phase: string, code = 'ABCD', quick = false) => ({ phase, code, quick }) as never;
  it('matches a live code room with the same code', () => {
    expect(isSameRoom('ABCD', conn('waiting'))).toBe(true);
  });
  it('rejects no code, other code, idle, failed and quick seats', () => {
    expect(isSameRoom(null, conn('waiting'))).toBe(false);
    expect(isSameRoom('WXYZ', conn('waiting'))).toBe(false);
    expect(isSameRoom('ABCD', conn('idle'))).toBe(false);
    expect(isSameRoom('ABCD', conn('failed'))).toBe(false);
    expect(isSameRoom('ABCD', conn('waiting', 'ABCD', true))).toBe(false);
  });
});

describe('leavesRoomOnNavigation', () => {
  it('leaves a pre-match room for an unrelated path', () => {
    expect(leavesRoomOnNavigation({ phase: 'waiting' } as never, false, '/profile', false)).toBe(true);
  });
  it('keeps the room for settings, account and status paths', () => {
    for (const p of ['/settings', '/account', '/profile/account', '/play/online/status']) {
      expect(leavesRoomOnNavigation({ phase: 'waiting' } as never, false, p, false)).toBe(false);
    }
  });
  it('keeps the room on the lobby path for the same room', () => {
    expect(leavesRoomOnNavigation({ phase: 'waiting' } as never, false, '/play/online', true)).toBe(false);
    expect(leavesRoomOnNavigation({ phase: 'waiting' } as never, false, '', true)).toBe(false);
  });
  it('does nothing when idle or a match runs', () => {
    expect(leavesRoomOnNavigation({ phase: 'idle' } as never, false, '/profile', false)).toBe(false);
    expect(leavesRoomOnNavigation({ phase: 'waiting' } as never, true, '/profile', false)).toBe(false);
  });
});
