import { afterEach, expect, it, vi } from 'vitest';
import { mountTouchSticks } from '../../../src/ui/screens/touch-sticks';
import { stubDom } from '../../support/dom-stub';

afterEach(() => vi.unstubAllGlobals());
it('mounts both sticks and the jump button before the #version anchor', () => {
  const d = stubDom(), insert = vi.fn();
  Object.assign(d.get('version'), { insertAdjacentHTML: insert });
  mountTouchSticks();
  expect(insert).toHaveBeenCalledTimes(1);
  const [where, html] = insert.mock.calls[0] as unknown as [string, string];
  expect(where).toBe('beforebegin');
  for (const id of ['stick', 'stick2', 'jumpbtn']) expect(html).toContain(`id="${id}"`);
});
