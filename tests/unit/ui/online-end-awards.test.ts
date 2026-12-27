import { afterEach, expect, it, vi } from 'vitest';
import { mountOnlineEnd } from '../../../src/ui/screens/online-end';
import { setLang } from '../../../src/i18n';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { UNRATED } from '../../../src/config/match-policy';
import { stubDocument } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { OnlineEndPorts } from '../../../src/ui/screens/online-end';

afterEach(() => { vi.unstubAllGlobals(); setLang('de'); });

it.each([true, false])('presents online awards, refreshes language and hides progression in Purist (winner %s)', won => {
  const button = () => ({ hidden: false, disabled: false, textContent: '', addEventListener: vi.fn() });
  const rematch = button(), leave = button(), note = button(), newRoom = button();
  const animate = vi.fn(), perfHost = { hidden: true }, entry = vi.fn();
  const card = { querySelector: () => ({ animate }) };
  // `animate` on the container times the board's reward sound (#2300); it never finishes here.
  const awards = { replaceChildren: vi.fn(), insertAdjacentHTML: vi.fn(), lastElementChild: card, animate: vi.fn(() => ({ finished: new Promise(() => {}), cancel() {} })) };
  const nodes: Record<string, unknown> = { '#oe-rematch': rematch, '#oe-mode': { hidden: true, textContent: '' }, '#oe-leave': leave, '#oe-note': note, '#oe-newroom': newRoom, '#oe-friend-row': { hidden: true }, '#oe-perf': perfHost, '#oe-friend': { hidden: false, disabled: false, textContent: '', addEventListener() {} }, '#oe-friend-note': { textContent: '' }, '#oe-rating': { hidden: true, dataset: {}, innerHTML: '' }, '.awards': awards };
  const element = {
    hidden: true, classList: { toggle: vi.fn() }, querySelectorAll: () => [],
    querySelector: (selector: string) => nodes[selector],
  };
  stubDocument({ activeElement: null, addEventListener() {}, getElementById: (id: string) => id === 'help' ? { insertAdjacentHTML() {} } : element });
  const ctx = fakePorts<OnlineEndPorts>({
    session: { mode: 'online', lastAwards: [{ name: 'Winner', xp: 90, gold: won ? 70 : 37, xpBefore: 0, xpAfter: 90, goldPoints: won ? 45 : 37, goldSets: won ? 15 : 0, goldGame: won ? 10 : 0, goldFactor: 1 }, null] },
    query: { features: { progression: true }, online: { rules: { mode: 'online', turbo: false, setsMode: 5, custom: { ...CUSTOM_DEFAULT } }, phase: 'ended', message: '', connectionAlive: true, conn: { rematch: { mine: false }, error: null, policy: UNRATED } } },
    actions: { online: { rematch: vi.fn() } }, perf: { entry },
  });
  const screen = mountOnlineEnd(ctx);
  screen.render(); screen.render();
  expect(entry).toHaveBeenCalledWith(perfHost);   // #2967: the board's place for the last online match
  expect(awards.insertAdjacentHTML).toHaveBeenCalledTimes(1);
  expect(awards.insertAdjacentHTML.mock.calls[0][1]).toContain(`+${won ? 70 : 37} Gold`);
  expect(awards.insertAdjacentHTML.mock.calls[0][1]).not.toContain('goldparts');
  expect(animate).toHaveBeenCalledTimes(1);
  expect(awards.animate).toHaveBeenCalledTimes(1);   // one reward cue per new result
  setLang('en'); screen.render();
  expect(awards.animate).toHaveBeenCalledTimes(1);   // a language repaint keeps it
  expect(awards.insertAdjacentHTML).toHaveBeenCalledTimes(2);
  expect(awards.insertAdjacentHTML.mock.calls[1][1]).toContain(`+${won ? 70 : 37} gold`);
  ctx.query.features.progression = false; screen.render();
  expect(awards.replaceChildren).toHaveBeenCalledTimes(3);
  expect(awards.insertAdjacentHTML).toHaveBeenCalledTimes(2);
  // Forfeit / no eligible profile supplies no award; rendering never invents one.
  Object.assign(ctx.session, { lastAwards: [null, null] });
  ctx.query.features.progression = true; screen.render();
  expect(awards.insertAdjacentHTML).toHaveBeenCalledTimes(2);
  expect(rematch.disabled).toBe(false);
});
