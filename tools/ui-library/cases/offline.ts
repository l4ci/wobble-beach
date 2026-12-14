import type {} from '../offline-fixture';
import { decl } from './offline.decl';
export { order } from './offline.decl';
import type { LibraryCase } from '../types';
import type { OnlineReach } from '../../../src/config/online-view';
import { serviceModel } from '../net-fixture';
import { economyPorts } from '../screen-fixture';
import { mountAppControls } from '../../../src/ui/components/app-controls';

type Mode = 'local' | 'live' | 'offline';
/** `pending`: the first economy read of the signed-in account has not answered yet, with no network error (`offline` mode, `offline()` false). */
let change: (mode: Mode, reach?: OnlineReach, profile?: boolean, pending?: boolean) => void;
const act = (mode: Mode, reach: OnlineReach = 'ok', profile = true, pending = false) => () => change(mode, reach, profile, pending);

export const catalogCases: LibraryCase[] = ['home', 'match', 'result'].map(where => ({
  ...decl(`offline-${where}`), title: `Offline indicator · ${where}`, group: 'Screens',
  description: 'The production toolbar reads the active profile economy and connection reach, updated in place. Local-only profiles have no warning.',
  sources: [{ file: 'src/ui/components/app-controls.ts', symbol: 'mountAppControls', selector: '#offline-indicator' }],
  owners: ['app-controls'],
  capabilities: 'Controlled read-only economy and reach; real home, HUD, result board and toolbar. No transport or reward changes.',
  expectations: [
    { state: 'offline', selector: '#offline-indicator:not([hidden])', act: act('offline') },
    { state: 'live', selector: '#offline-indicator[hidden]', act: act('live') },
    { state: 'browser-offline', selector: '#offline-indicator:not([hidden])', act: act('live', 'offline') },
    { state: 'unreachable', selector: '#offline-indicator:not([hidden])', act: act('live', 'unreachable') },
    { state: 'local-only', selector: '#offline-indicator[hidden]', act: act('local', 'offline') },
    { state: 'no-profile', selector: '#offline-indicator[hidden]', act: act('offline', 'offline', false) },
    { state: 'pending', selector: '#offline-indicator[hidden]', act: act('offline', 'ok', true, true) },
    { state: 'explanation', selector: '#app-controls .helppanel:not([hidden])', act: () => {
      change('offline'); document.getElementById('offline-indicator')!.click();
    } },
  ],
  async mount(fixture) {
    const svc = await serviceModel(fixture, { profile: true, sessionMode: 'bot', matchPhase: where === 'home' ? 'menu' : where === 'result' ? 'over' : 'play' });
    let mode: Mode = 'offline', waiting = false;
    svc.ctx.economy = economyPorts(svc.ctx.session, { mode: () => mode, offline: () => mode === 'offline' && !waiting });
    let toolbar: ReturnType<typeof mountAppControls>;
    if (where === 'home') {
      const { mountMainMenu } = await import('../../../src/ui/screens/main-menu');
      const home = mountMainMenu(document.getElementById('menu')!, svc.ctx);
      svc.ctx.router.register(home.def, home.el); svc.ctx.router.show('m-step1'); home.render();
      const { updateProfileButton } = await import('../../../src/ui/screens/profile');
      updateProfileButton(svc.ctx.session.profile!, 1450);
      document.getElementById('menubtn')!.classList.add('hidden');
      toolbar = mountAppControls(document.body, svc.ctx);
    } else {
      const backdrop = await (await import('./canvas')).mountMatchBackdrop(fixture, svc.ctx);
      toolbar = backdrop.toolbar;
      const [{ scoreBlockBox }, { view }] = await Promise.all([import('../../../src/render/hud'), import('../../../src/render/view')]);
      window.__offlineIndicatorScore = () => scoreBlockBox(view, undefined, backdrop.sets, toolbar.bounds());
      if (where === 'result') {
        const { mountGameOver } = await import('../../../src/ui/screens/game-over');
        mountGameOver(svc.ctx).render();
      }
    }
    const profile = svc.ctx.session.profile;
    change = (next, reach = 'ok', hasProfile = true, pending = false) => {
      mode = next; waiting = pending; svc.online.reach = reach; svc.ctx.session.profile = hasProfile ? profile : null;
      toolbar.update({ visible: true });
    };
    window.__offlineIndicatorFixture = change;
    window.__offlineIndicatorLanguage = async lang => {
      const { loadLang, setLang } = await import('../../../src/i18n');
      const { applyI18n } = await import('../../../src/ui/i18n-dom');
      await loadLang(lang); setLang(lang); applyI18n(document); toolbar.update({ visible: true });
    };
    toolbar.update({ visible: true });
  },
}));

