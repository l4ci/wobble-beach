import { describe, expect, it } from 'vitest';
import { PHASES, isBracket, isIdleMenu, isMatchPaused, isMatchRunning, isMatchLive, isMatchPresent, isPausableOffline } from '../../../src/sim/phase-class';
import { inMatch } from '../../../src/app/in-match';
import type { Phase } from '../../../src/sim/types';

type Name = 'idleMenu' | 'bracket' | 'running' | 'paused' | 'live' | 'present' | 'pausableOffline';
const fns: Record<Name, (p: Phase) => boolean> = {
  idleMenu: isIdleMenu, bracket: isBracket, running: isMatchRunning, paused: isMatchPaused,
  live: isMatchLive, present: isMatchPresent, pausableOffline: isPausableOffline,
};
const expected: Record<Phase, Name[]> = {
  menu: ['idleMenu'],
  tourney: ['bracket'],
  countdown: ['running', 'live', 'present', 'pausableOffline'],
  serve: ['running', 'live', 'present', 'pausableOffline'],
  play: ['running', 'live', 'present', 'pausableOffline'],
  point: ['running', 'live', 'present', 'pausableOffline'],
  setend: ['running', 'live', 'present', 'pausableOffline'],
  paused: ['paused', 'live', 'present'],
  over: ['present', 'pausableOffline'],
};

describe('phase classes', () => {
  it('covers every phase', () => expect(Object.keys(expected).sort()).toEqual([...PHASES].sort()));
  for (const phase of PHASES) {
    it(`${phase} matches the toolbar inMatch rule`, () => expect(inMatch(phase)).toBe(isMatchLive(phase)));
    for (const name of Object.keys(fns) as Name[]) {
      it(`${phase} ${expected[phase].includes(name) ? 'is' : 'is not'} ${name}`, () => {
        expect(fns[name](phase)).toBe(expected[phase].includes(name));
      });
    }
  }
});
