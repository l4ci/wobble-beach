import { describe, expect, it } from 'vitest';
import { createShowInputAssignments } from '../../../src/app/input-assignments';

function setup(tournament: boolean) {
  const log: string[] = [];
  const show = createShowInputAssignments({
    resetInput: () => log.push('reset'), releasePointerLock: () => log.push('unlock'), isTournament: () => tournament,
    showTournamentUi: () => log.push('tournament'), showMatchSetup: () => log.push('setup'),
  });
  return { show, log };
}

describe('showInputAssignments', () => {
  it('in a tournament, resets input, releases the pointer and returns to the bracket', () => {
    const { show, log } = setup(true);
    show();
    expect(log).toEqual(['reset', 'unlock', 'tournament']);
  });
  it('otherwise resets input, releases the pointer and shows match setup', () => {
    const { show, log } = setup(false);
    show();
    expect(log).toEqual(['reset', 'unlock', 'setup']);
  });
});
