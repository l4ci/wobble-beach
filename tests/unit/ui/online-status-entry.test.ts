import { describe, expect, it } from 'vitest';
import { createStatusEntry, type OnlineStatusEntry } from '../../../src/ui/screens/online-status';

function fake() {
  const log: string[] = [];
  const entry = createStatusEntry({
    router: { show: id => log.push(`show:${id}`) },
    render: () => log.push('render'),
    replay: quick => log.push(quick ? 'replay:quick' : 'replay:full'),
  });
  return { entry, log };
}

describe('online status open entry (#1666)', () => {
  it.each<[OnlineStatusEntry, string[]]>([
    ['play', ['show:m-online-status', 'render', 'replay:full']],
    ['lobby', ['show:m-online-status', 'render', 'replay:full']],
    ['again', ['show:m-online-status', 'render', 'replay:full']],
    ['resume', ['show:m-online-status', 'render']],
    ['address', ['show:m-online-status', 'render', 'replay:full']],
    ['history', ['show:m-online-status', 'render', 'replay:quick']],
  ])('%s: shows, renders, then plays its animation', (how, steps) => {
    const { entry, log } = fake();
    entry.open(how);
    expect(log).toEqual(steps);
  });

  it.each<'menu' | 'play' | 'lobby'>(['menu', 'play', 'lobby'])('a search started from %s is where Back lands, once', from => {
    const { entry } = fake();
    entry.open(from);
    expect(entry.leave()).toBe(from);
    expect(entry.leave()).toBe('lobby');   // the origin is spent: the next Back without a new start goes to the lobby
  });

  it('a return to the search in progress keeps its origin', () => {
    const { entry } = fake();
    entry.open('play');
    for (const how of ['again', 'resume', 'address', 'history'] as const) entry.open(how);
    expect(entry.leave()).toBe('play');
  });

  it.each<'menu' | 'play' | 'lobby'>(['menu', 'play', 'lobby'])('a search from %s, its match, then Ranked again or a new room: Back still lands on %s', from => {
    const { entry, log } = fake();
    entry.open(from);
    log.length = 0;
    entry.open('again');
    expect(log).toEqual(['show:m-online-status', 'render', 'replay:full']);
    expect(entry.leave()).toBe(from);
  });

  it('without a recorded start (a reload onto the board) Back lands in the lobby', () => {
    const { entry } = fake();
    entry.open('address');
    expect(entry.leave()).toBe('lobby');
  });
});
