import { describe, expect, it } from 'vitest';
import { ORIGIN_HOME, createHomeReturn, type CardOrigin, type HomeScreenId } from '../../../src/ui/router';

function fake() {
  const log: string[] = [];
  const home = createHomeReturn({
    router: { show: id => log.push(`show:${id}`), standsUnder: () => false },
    render: id => log.push(`render:${id}`),
    setTitle: text => log.push(`title:${text}`),
    replay: id => log.push(`replay:${id}`),
  });
  return { home, log };
}

const ret = (id: HomeScreenId): string[] => ['title:Wobble Beach', `show:${id}`, `render:${id}`, `replay:${id}`];

describe('createHomeReturn (#1664)', () => {
  it.each<HomeScreenId>(['m-step1', 'm-sub', 'm-pause', 'm-online'])('returns to %s: title, show, render, quick return', id => {
    const { home, log } = fake();
    home.to(id);
    expect(log).toEqual(ret(id));
  });
  it('restores only the title for a card that leaves without a return', () => {
    const { home, log } = fake();
    home.title();
    expect(log).toEqual(['title:Wobble Beach']);
  });
});

describe('origin table of the card Back callbacks (#1666)', () => {
  // Stats, quests, leaderboard and online status read this one table; a new origin needs a row, not a new switch.
  const expected: Record<CardOrigin, HomeScreenId> = { menu: 'm-step1', pause: 'm-pause', play: 'm-sub', lobby: 'm-online', direct: 'm-online' };
  it('maps every origin to its home screen', () => {
    expect(ORIGIN_HOME).toEqual(expected);
  });
  it.each(Object.entries(expected) as [CardOrigin, HomeScreenId][])('back from %s returns to %s through the home return', (from, id) => {
    const { home, log } = fake();
    home.back(from);
    expect(log).toEqual(ret(id));
  });
});
