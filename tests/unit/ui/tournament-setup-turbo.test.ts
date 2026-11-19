import { afterEach, expect, it, vi } from 'vitest';
import { setLang } from '../../../src/i18n';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { chips } from '../../../src/ui/components/chips';
import { mountTournamentSetup } from '../../../src/ui/screens/tournament-setup';

vi.mock('../../../src/ui/components/chips', () => ({ chips: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); setLang('de'); });

it.each(['de', 'en'] as const)('tournament Turbo has its approved decorative bolt (%s)', lang => {
  setLang(lang);
  const element = () => ({
    addEventListener() {}, appendChild() {}, querySelectorAll: () => [],
  }) as unknown as HTMLElement;
  const nodes = new Map<string, HTMLElement>();
  vi.stubGlobal('document', {
    getElementById(id: string) {
      if (!nodes.has(id)) nodes.set(id, element());
      return nodes.get(id);
    },
    createElement: element,
  });
  const root = { querySelector: () => null, insertAdjacentHTML() {} } as unknown as HTMLElement;
  const { session } = createAppState({ createFxState, rng: seededRng(1) });
  // No participant rows are needed to inspect the independent speed picker.
  session.tour.players = [];
  const handle = mountTournamentSetup(root, { session } as Parameters<typeof mountTournamentSetup>[1]);
  handle.render();
  const call = vi.mocked(chips).mock.calls.find(([host]) => host === nodes.get('t-speed'));
  const turbo = call![1].find(option => option.value === true);
  expect(turbo).toMatchObject({ label: lang === 'de' ? 'Turbo · bis 10' : 'Turbo · to 10', icon: { id: 'achievement:bolt' } });
});
