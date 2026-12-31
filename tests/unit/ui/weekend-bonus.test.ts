import { expect, it, vi } from 'vitest';
import { mountWeekendBonus } from '../../../src/ui/components/weekend-bonus';
import * as medal from '../../../src/ui/components/weekend-medal';

const SUNDAY = Date.parse('2026-12-27T16:00:00Z'), MONDAY = Date.parse('2026-12-28T16:00:00Z');
const mounted = async (now: number, isConnected: boolean, purist = false) => {
  const render = vi.fn(), mount = vi.spyOn(medal, 'mountWeekendMedal').mockReturnValue({ render });
  const container = { isConnected } as HTMLElement;
  mountWeekendBonus(container, container, () => now, () => purist, () => true).render();
  await vi.dynamicImportSettled();
  const calls = mount.mock.calls.length; mount.mockRestore();
  return { calls, render };
};

it('draws the medal once its file has arrived, on a weekend only and never in Purist (#2992)', async () => {
  const sunday = await mounted(SUNDAY, true);
  expect(sunday.calls).toBe(1);
  expect(sunday.render).toHaveBeenCalledWith(2, Date.parse('2026-12-28T00:00:00Z'), SUNDAY);
  expect((await mounted(MONDAY, true)).calls).toBe(0);
  expect((await mounted(SUNDAY, true, true)).calls).toBe(0);
});

it('leaves the page alone when the screen went away during the fetch', async () => {
  expect((await mounted(SUNDAY, false)).calls).toBe(0);
});

it('its clock rests while the menu is hidden, for example behind a match (#3160)', () => {
  let tick = () => {}, shown = false; const now = vi.fn(() => MONDAY);
  const container = { isConnected: true, ownerDocument: { defaultView: { setInterval: (run: () => void) => { tick = run; } } } } as unknown as HTMLElement;
  mountWeekendBonus(container, container, now, () => false, () => shown);
  tick(); expect(now).not.toHaveBeenCalled();
  shown = true; tick(); expect(now).toHaveBeenCalledOnce();
});
