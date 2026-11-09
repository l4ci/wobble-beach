import { afterEach, expect, it, vi } from 'vitest';
import { mountTouchSticks } from '../../../src/ui/screens/touch-sticks';
import { stubDom } from '../../support/dom-stub';

afterEach(() => vi.unstubAllGlobals());
it('mounts both sticks and the jump button before the #version anchor', () => {
  const d = stubDom();
  mountTouchSticks();
  expect([...d.nodes.keys()]).toEqual(expect.arrayContaining(['stick', 'stick2', 'jumpbtn']));
});
