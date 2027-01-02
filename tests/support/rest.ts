import { expect, type FrameLocator, type Locator, type Page } from '@playwright/test';

/**
 * Waits until the screen is at rest: the fonts are loaded and every animation that has an end has reached it. Endless ones run on.
 * A page or preview frame means its whole document. A locator means its elements, what they hold and the boxes around them
 * (the transform of an ancestor moves their rects). A hidden element has no animations: check that it shows first.
 * `finish` jumps to the end instead of watching the animations play: a loaded machine can leave one unfinished for seconds (#2342).
 * `fonts: false` skips the wait for the fonts, for a test that holds a font back.
 * Fails with the names of the animations that have not ended.
 */
export async function atRest(target: Page | FrameLocator | Locator, { finish = false, fonts = true } = {}): Promise<void> {
  const root = 'evaluateAll' in target ? target : target.locator(':root');
  await root.first().waitFor({ state: 'attached' });
  // Polled from here, not in the page: a page that is busy for seconds (the replay viewer) would starve its own poll.
  await expect.poll(() => root.evaluateAll(async (elements, { finish, fonts }) => {
    if (fonts) await elements[0]?.ownerDocument.fonts.ready;
    const running = (): Animation[] => {
      const all = new Set<Animation>();
      for (const element of elements) {
        for (const a of element.getAnimations({ subtree: true })) all.add(a);
        for (let box = element.parentElement; box; box = box.parentElement) for (const a of box.getAnimations()) all.add(a);
      }
      return [...all].filter(a => a.effect?.getComputedTiming().endTime !== Infinity && a.playState !== 'finished');
    };
    if (finish) for (const a of running()) a.finish();
    return running().map(a => {
      const on = (a.effect as KeyframeEffect).target;
      const name = (a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty ?? a.id;
      return `${name} (${a.playState}) on ${on?.tagName.toLowerCase()}#${on?.id}.${on?.getAttribute('class')}`;
    });
  }, { finish, fonts }), { message: 'animations that should have ended', timeout: 10_000, intervals: [20, 50, 100] }).toEqual([]);
}
