import { describe, expect, it } from 'vitest';
import { createHomeReturn, type HomeScreenId } from '../../../src/ui/router';

function fake() {
  const log: string[] = [];
  const home = createHomeReturn({
    router: { show: id => log.push(`show:${id}`) },
    render: id => log.push(`render:${id}`),
    setTitle: text => log.push(`title:${text}`),
    replay: id => log.push(`replay:${id}`),
  });
  return { home, log };
}

describe('createHomeReturn (#1664)', () => {
  it.each<HomeScreenId>(['m-step1', 'm-sub', 'm-pause'])('returns to %s: title, show, render, quick return', id => {
    const { home, log } = fake();
    home.to(id);
    expect(log).toEqual(['title:Wobble Beach', `show:${id}`, `render:${id}`, `replay:${id}`]);
  });
  it('restores only the title for a card that leaves without a return', () => {
    const { home, log } = fake();
    home.title();
    expect(log).toEqual(['title:Wobble Beach']);
  });
});
