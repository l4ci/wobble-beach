import type {} from '../link-status-fixture';
import { cloudOf } from '../cloud-fixture';
import { decl } from './link-status.decl';
export { order } from './link-status.decl';
import type { LibraryCase } from '../types';
import type { LinkView } from '../../../src/ui/components/link-status';
import { LINK_WAIT_NOTICE_MS } from '../../../src/ui/components/link-status';
import { serviceModel } from '../net-fixture';
import { economyPorts } from '../screen-fixture';
import { t, type TextKey } from '../../../src/i18n';

const LIVE: LinkView = { active: true, rttMs: 48, jitterMs: 4, waiting: false, waitMs: 0, waitPhases: 0 };
let change: (patch: Partial<LinkView>, offline?: boolean) => void;
const act = (patch: Partial<LinkView>, offline = false) => () => change(patch, offline);
const label = (key: TextKey) => () => t(key);
/** A wait that began at the previous read and has now run past the notice threshold. */
const stall = (): void => { change({ ...LIVE, rttMs: 240, jitterMs: 60, waiting: true, waitMs: 400, waitPhases: 3 }); change({ waitMs: 400 + LINK_WAIT_NOTICE_MS + 40 }); };

export const catalogCases: LibraryCase[] = [{
  ...decl('online-link-status'), title: 'Online link · quality mark and waiting notice', group: 'Screens',
  description: 'During an online match the top-left corner shows the link quality as filled bars (3 good, 2 fair, 1 poor) with an accessible name, and a notice while the match waits for the opponent longer than 200 ms. Under the offline icon it moves down; the notice docks centred under the score block.',
  sources: [{ file: 'src/ui/components/link-status.ts', symbol: 'mountLinkStatus', selector: '#link-status' }],
  owners: ['link-status'],
  capabilities: 'Controlled read-only NetStats values over the real HUD backdrop and toolbar. No runner, transport or clock.',
  expectations: [
    { state: 'good', selector: '#link-mark[data-bars="3"][data-q=good][role=img][aria-label]:not([hidden])', act: act(LIVE) },
    { state: 'good', selector: '#link-wait:empty' },
    { state: 'fair', selector: '#link-mark[data-bars="2"][data-q=fair][aria-label]', act: act({ ...LIVE, rttMs: 150, jitterMs: 12 }) },
    { state: 'poor', selector: '#link-mark[data-bars="1"][data-q=poor][aria-label]', act: act({ ...LIVE, rttMs: 320, jitterMs: 70 }) },
    { state: 'measuring', selector: '#link-status[hidden]', act: act({ ...LIVE, rttMs: null, jitterMs: null }) },
    { state: 'waiting', selector: '#link-wait[role=status]', text: label('online.link.waiting'), act: stall },
    { state: 'beside-offline', selector: '#offline-indicator:not([hidden])', act: act(LIVE, true) },
    { state: 'beside-offline', selector: '#link-status:not([hidden]) #link-mark[data-bars="3"]' },
    { state: 'not-online', selector: '#link-status[hidden]', act: act({ ...LIVE, active: false }) },
  ],
  async mount(fixture) {
    const svc = await serviceModel(fixture, { profile: true, sessionMode: 'online', matchPhase: 'play' });
    let offline = false;
    cloudOf(svc.ctx).economy = economyPorts(svc.ctx.session, { mode: () => (offline ? 'offline' : 'live') });
    const backdrop = await (await import('./canvas')).mountMatchBackdrop(fixture, svc.ctx);
    const [{ mountLinkStatus }, { scoreBlockBox }, { view: fitView }] = await Promise.all([
      import('../../../src/ui/components/link-status'), import('../../../src/render/hud'), import('../../../src/render/view'),
    ]);
    let current: LinkView = { ...LIVE };
    const score = () => scoreBlockBox(fitView, undefined, backdrop.sets, backdrop.toolbar.bounds());
    const link = mountLinkStatus(document.body, () => current, score);
    change = (patch, nextOffline = false) => {
      current = { ...current, ...patch }; offline = nextOffline;
      backdrop.toolbar.update({ visible: true }); link.render();
    };
    window.__linkStatusFixture = change;
    window.__linkStatusScore = score;
    window.__linkStatusLanguage = async lang => {
      const { loadLang, setLang } = await import('../../../src/i18n');
      await loadLang(lang); setLang(lang); link.render();
    };
    link.render();
  },
}];
