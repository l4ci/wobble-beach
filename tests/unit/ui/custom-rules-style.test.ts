// The rules block stands open here: the reset button hides with the folded rows (#3257).
vi.mock('../../../src/ui/components/summary-fold', () => ({ mountSummaryFold: () => ({ render() {}, reset() {}, open: () => true }) }));
vi.mock('../../../src/ui/components/setup-court', async original => ({ ...await original<typeof import('../../../src/ui/components/setup-court')>(), mountSetupCourt: () => ({ draw() {} }) }));
vi.mock('../../../src/ui/components/player-tiles', () => ({ mountPlayerTiles: () => ({ draw() {}, rename() {}, at: () => ({ focus() {} }) }) }));
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { twoHumans } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';
import { mountMatchSetup, type MatchSetupPorts } from '../../../src/ui/screens/match-setup';
import { mountTournamentSetup, type TournamentSetupPorts } from '../../../src/ui/screens/tournament-setup';
import { elementDom } from './fake-dom';
import { fakePorts } from './fake-ports';

// The custom rules in the menu style (#3075).
afterEach(() => { vi.unstubAllGlobals(); });

function mounted(custom: boolean, menuMode: 'start' | 'pause' = 'start') {
  const dom = elementDom(), app = createAppState({ createFxState, rng: seededRng(7) }), s = app.session, saveSettings = vi.fn();
  Object.assign(s, { profile: null, profiles: [], mode: 'bot' }); s.custom.on = custom;
  const ctx = fakePorts<MatchSetupPorts>({
    session: s, hasFine: true, hasCoarse: false, hasTilt: false, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }), padClaim: { fallback: () => null, state: () => ({ needed: false, sides: [null, null] }), claim: () => () => {} },
    query: { phase: menuMode === 'pause' ? 'paused' : 'menu', twoHumans: () => twoHumans(app), menuMode, tiltDenied: false, profileAt: () => null, profileById: () => null, inputSelection: () => ['wasd'], botName: () => 'Bob', sideColor: () => '#000' },
    actions: { applyCoopProfiles() {}, applyColors() {}, saveSettings, startMatch() {} },
  });
  mountMatchSetup(dom.root, ctx).render();
  const parts = (id: string, className: string) => dom.get(id).descendants().filter(n => n.className === className);
  return { ...dom, session: s, saveSettings, parts };
}
const texts = (nodes: { textContent: string }[]) => nodes.map(n => n.textContent);

describe('custom rules in the menu style', () => {
  it('shows sets as the same joined strip in Standard and in the custom game', () => {
    const strip = ['1 Satz', 'Best of 3', 'Best of 5'];
    expect(texts(mounted(false).parts('c-sets', 'strip-opt'))).toEqual(strip);
    expect(texts(mounted(true).parts('cu-sets', 'strip-opt'))).toEqual(strip);
  });

  it('writes a picked set count and lead into the custom rules', () => {
    const dom = mounted(true);
    dom.parts('cu-sets', 'strip-opt')[1].click();
    dom.parts('cu-deuce', 'strip-opt')[1].click();
    expect([dom.session.custom.sets, dom.session.custom.deuce, dom.saveSettings.mock.calls.length]).toEqual([3, false, 2]);
  });

  it.each(['golden', 'catchup', 'speedup'] as const)('shows %s as a switch that changes the rule', key => {
    const dom = mounted(true), [toggle] = dom.parts(`cu-${key}`, 'swt');
    expect([toggle?.getAttribute('role'), toggle?.getAttribute('aria-checked'), toggle?.getAttribute('aria-labelledby')]).toEqual(['switch', 'false', `l-cu-${key}`]);
    toggle.click();
    expect(dom.session.custom[key]).toBe(true);
  });

  it('locks strips and switches in the pause', () => {
    const dom = mounted(true, 'pause'), option = dom.parts('cu-sets', 'strip-opt')[1];
    expect([option.getAttribute('aria-disabled'), dom.parts('cu-golden', 'swt')[0].disabled]).toEqual(['true', true]);
    option.click();
    expect([dom.session.custom.sets, dom.saveSettings.mock.calls.length]).toEqual([1, 0]);
  });

  it('keeps the reset button in the bottom row, before Play, and only in the custom game', () => {
    const dom = mounted(true), foot = dom.markup().slice(dom.markup().indexOf('<div class="actions">'));
    expect(foot.indexOf('id="reset-cu-"')).toBeGreaterThan(0);
    expect(foot.indexOf('id="m-play"')).toBeGreaterThan(foot.indexOf('id="reset-cu-"'));
    expect([dom.get('reset-cu-').hidden, dom.get('reset-cu-').textContent, dom.get('reset-cu-').getAttribute('aria-label')]).toEqual([false, 'Zurücksetzen', 'Auf Standard zurücksetzen']);
    expect(mounted(false).get('reset-cu-').hidden).toBe(true);
  });

  it('shows the tournament rules as strips', () => {
    const dom = elementDom(), { session } = createAppState({ createFxState, rng: seededRng(1) });
    session.tour.players = [];
    mountTournamentSetup(dom.root, fakePorts<TournamentSetupPorts>({ session, hasFine: true, hasCoarse: false, hasTilt: false, hasGamepadApi: false,
      deviceEnv: () => ({ gamepads: 0, coarseOnly: false, shortSide: 800 }), query: { tiltDenied: false, inputSelection: () => ['arrows'], profileById: () => null }, actions: { saveSettings() {} } })).render();
    const strip = (id: string) => texts(dom.get(id).descendants().filter(n => n.className === 'strip-opt'));
    expect([strip('t-rules'), strip('t-sets'), strip('t-speed'), strip('t-format')]).toEqual([
      ['Standard', 'Eigener Modus'], ['1 Satz', 'Best of 3', 'Best of 5'], ['Normal · bis 15', 'Turbo · bis 10'], ['Single Elimination', 'Double Elimination']]);
  });
});
