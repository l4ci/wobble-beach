import { describe, expect, it } from 'vitest';
import { createMatchLifecycle } from '../../../src/app/match-lifecycle';

const mk = (trial = false, asks?: string[]) => {
  const calls: string[] = [];
  const lifecycle = createMatchLifecycle({
    recordPlay: () => calls.push('play'),
    startQuests: () => calls.push('quests'),
    visitStart: mode => calls.push(`visit-start:${mode}`),
    visitEnd: mode => calls.push(`visit-end:${mode}`),
    finish: winner => calls.push(`finish:${winner}`),
    rerollPicks: (kinds, opts) => calls.push(`reroll:${kinds.join('+')}:${opts.matchOver}`),
    releasePointer: () => calls.push('release'),
    trial: () => trial, trialChanged: () => { if (trial) calls.push('trial'); },
    askRating: () => { if (asks) asks.push('ask'); }, dropRating: () => { if (asks) asks.push('drop'); },
  });
  return { lifecycle, calls };
};

it('3065 a trial match is no visit: neither its start, its end nor giving it up is reported', () => {
  const { lifecycle, calls } = mk(true);
  lifecycle.started('bot', 'new'); lifecycle.started('bot', 'rematch'); lifecycle.ended(0, 'bot'); lifecycle.givenUp('bot');
  expect(calls.filter(c => /^(visit|play)/.test(c))).toEqual([]);
  expect(calls.filter(c => c === 'trial')).toHaveLength(2);
});
it.each(['new', 'rematch', 'resume', 'auto', 'attract'] as const)('3065 every start (%s) says which trial plays, so the bar of an old one goes', how => {
  let told = 0;
  const none = () => {};
  createMatchLifecycle({ recordPlay: none, startQuests: none, visitStart: none, visitEnd: none, finish: none, rerollPicks: none, releasePointer: none, trial: () => false, trialChanged: () => { told++; }, askRating: none, dropRating: none }).started('online', how);
  expect(told).toBe(1);
});

describe('a match started (#2095)', () => {
  it.each(['bot', '2p', 'tournament', 'bots'] as const)('%s, new: records the play, starts the quests, then reports the visit', mode => {
    const { lifecycle, calls } = mk(); lifecycle.started(mode, 'new');
    expect(calls).toEqual(['play', 'quests', `visit-start:${mode}`]);
  });
  it('a continued bot match (#2407) is no new play: the quests and the visit run again, the play history does not', () => {
    const { lifecycle, calls } = mk(); lifecycle.started('bot', 'resume');
    expect(calls).toEqual(['quests', 'visit-start:bot']);
  });
  it('online: a handshake opens a match like any other start', () => {
    const { lifecycle, calls } = mk(); lifecycle.started('online', 'new');
    expect(calls).toEqual(['play', 'quests', 'visit-start:online']);
  });
  it.each(['bot', '2p'] as const)('player rematch (%s) reports the match start like a new match', mode => {
    const { lifecycle, calls } = mk(); lifecycle.started(mode, 'rematch');
    expect(calls).toEqual(['play', 'quests', `visit-start:${mode}`]);
  });
  it('bot-vs-bot automatic restart records play and quests but reports no visit: not a visitor action (#948)', () => {
    const { lifecycle, calls } = mk(); lifecycle.started('bots', 'auto');
    expect(calls).toEqual(['play', 'quests']);
  });
  it('attract match records and reports nothing: it is scenery (#1240)', () => {
    const { lifecycle, calls } = mk(); lifecycle.started('bots', 'attract');
    expect(calls).toEqual([]);
  });
});

describe('a match ended', () => {
  it.each(['bot', '2p', 'online', 'tournament'] as const)('%s: finishes, reports the end once, then rerolls the Random picks (#577) and releases the pointer', mode => {
    const { lifecycle, calls } = mk(); lifecycle.ended(0, mode);
    expect(calls).toEqual(['finish:0', `visit-end:${mode}`, 'reroll:ball+color:true', 'release']);
  });
  it('bot vs bot only finishes: it restarts itself, reports nothing and keeps its picks', () => {
    const { lifecycle, calls } = mk(); lifecycle.ended(1, 'bots');
    expect(calls).toEqual(['finish:1']);
  });
});

describe('the question for a rating (#3096)', () => {
  it.each(['new', 'rematch', 'resume', 'auto', 'attract'] as const)('goes with every start (%s)', how => {
    const asks: string[] = []; mk(false, asks).lifecycle.started('bot', how);
    expect(asks).toEqual(['drop']);
  });
  it.each(['bot', '2p', 'online', 'tournament'] as const)('%s: a finished match counts', mode => {
    const asks: string[] = []; mk(false, asks).lifecycle.ended(0, mode);
    expect(asks).toEqual(['ask']);
  });
  it('does not count bot vs bot, a trial or a match that was given up', () => {
    const asks: string[] = [], { lifecycle } = mk(false, asks);
    lifecycle.ended(0, 'bots'); lifecycle.givenUp('bot'); mk(true, asks).lifecycle.ended(0, 'bot');
    expect(asks).toEqual([]);
  });
});
