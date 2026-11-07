import { afterEach, expect, it, vi } from 'vitest';
import type { UiContext } from '../../../src/ui/context';
import { mountOnlineEnd } from '../../../src/ui/screens/online-end';
import { setLang } from '../../../src/i18n';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';

afterEach(() => { vi.unstubAllGlobals(); setLang('de'); });

it.each([true, false])('presents online awards, refreshes language and hides progression in Purist (winner %s)', won => {
  const button = () => ({ hidden: false, disabled: false, textContent: '', addEventListener: vi.fn() });
  const rematch = button(), leave = button(), note = button(), newRoom = button(), rewardsNotice = button();
  const animate = vi.fn();
  const card = { querySelector: () => ({ animate }) };
  const awards = { replaceChildren: vi.fn(), insertAdjacentHTML: vi.fn(), lastElementChild: card };
  const nodes: Record<string, unknown> = { '#oe-rematch': rematch, '#oe-leave': leave, '#oe-note': note, '#oe-newroom': newRoom, '#oe-rewards': rewardsNotice, '.awards': awards };
  const element = {
    hidden: true, classList: { toggle: vi.fn() }, querySelectorAll: () => [],
    querySelector: (selector: string) => nodes[selector],
  };
  vi.stubGlobal('document', { getElementById: (id: string) => id === 'help' ? { insertAdjacentHTML() {} } : element });
  const ctx = {
    session: { mode: 'online', lastAwards: [{ name: 'Winner', xp: 90, gold: won ? 70 : 37, xpBefore: 0, xpAfter: 90, goldPoints: won ? 45 : 37, goldSets: won ? 15 : 0, goldGame: won ? 10 : 0, goldFactor: 1 }, null] },
    query: { features: { progression: true }, online: { rules: { mode: 'online', turbo: false, setsMode: 5, custom: { ...CUSTOM_DEFAULT } }, phase: 'ended', message: '', connectionAlive: true, conn: { rematch: { mine: false }, error: null } } },
    actions: { online: { rematch: vi.fn() } },
  } as unknown as UiContext;
  const screen = mountOnlineEnd(ctx);
  screen.render(); screen.render();
  expect(awards.insertAdjacentHTML).toHaveBeenCalledTimes(1);
  expect(rewardsNotice.hidden).toBe(true);
  expect(awards.insertAdjacentHTML.mock.calls[0][1]).toContain(`+${won ? 70 : 37} Gold`);
  expect(awards.insertAdjacentHTML.mock.calls[0][1]).toContain(won ? '45 Punkte · 15 Satz · 10 Sieg' : '37 Punkte');
  expect(animate).toHaveBeenCalledTimes(1);
  setLang('en'); screen.render();
  expect(awards.insertAdjacentHTML).toHaveBeenCalledTimes(2);
  expect(awards.insertAdjacentHTML.mock.calls[1][1]).toContain(won ? '45 points · 15 set · 10 win' : '37 points');
  ctx.query.features.progression = false; screen.render();
  expect(awards.replaceChildren).toHaveBeenCalledTimes(3);
  expect(awards.insertAdjacentHTML).toHaveBeenCalledTimes(2);
  // Forfeit / no eligible profile supplies no award; rendering never invents one.
  Object.assign(ctx.session, { lastAwards: [null, null] });
  ctx.query.features.progression = true; screen.render();
  expect(awards.insertAdjacentHTML).toHaveBeenCalledTimes(2);
  ctx.query.online.rules.custom.on = true; screen.render();
  expect(rewardsNotice.hidden).toBe(false);
  expect(rewardsNotice.textContent).toContain('no XP or gold');
  expect(rematch.disabled).toBe(false);
});
