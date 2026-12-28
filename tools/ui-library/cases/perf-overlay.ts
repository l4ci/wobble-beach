import { PERF_HISTORIES } from '../perf-fixture';
import { cloudOf } from '../cloud-fixture';
import { decl } from './perf-overlay.decl';
export { order } from './perf-overlay.decl';
import type { LibraryCase } from '../types';
import type { PerfHistory } from '../../../src/storage/perf-history';
import type { PerfView } from '../../../src/ui/screens/perf-overlay';
import { serviceModel } from '../net-fixture';
import { economyPorts } from '../screen-fixture';
import { specimen } from '../scaffold';
import { t, type TextKey } from '../../../src/i18n';

const LINK: PerfView['link'] = { active: true, rttMs: 48, jitterMs: 4, waiting: false, waitMs: 400, waitPhases: 1 };
const GOOD: PerfView = { fps: 60, frameMs: 4.2, link: LINK, path: { kind: 'lan', transport: 'udp' } };
const FRAMES: PerfView = { ...GOOD, link: { ...LINK, active: false } };
const text = (key: TextKey) => () => t(key);

let show: (view: PerfView | null, offline?: boolean) => void;
const act = (view: PerfView) => () => show(view);

let history: PerfHistory | null = null, redraw = (): void => {}, closePopup = (): void => {};
const openLast = (h: PerfHistory) => () => { closePopup(); history = h; redraw(); document.querySelector<HTMLElement>('.perf-last-open')!.click(); };

export const catalogCases: LibraryCase[] = [{
  ...decl('perf-overlay'), title: 'Performance overlay · frame rate and connection', group: 'Screens',
  description: 'The display of the switch "Performance overlay": one line at the top centre, above the score, which moves down only as far as the line needs. An online match adds the connection: its step as bars and a word, delay and variation, the connection type, and the time waited for the other player. The round connection mark is then part of it. Where the line is too long, it leaves out the least important values.',
  sources: [{ file: 'src/ui/screens/perf-overlay.ts', symbol: 'mountPerfOverlay', selector: '#perf-overlay' }],
  owners: ['perf-overlay', 'link-status'],
  capabilities: 'Controlled values over the real HUD backdrop, toolbar and connection mark. No runner, transport or clock.',
  expectations: [
    { state: 'good-same-network', selector: '#perf-overlay[data-link]:not([hidden]) .po-link[data-bars="3"][data-rate=good]', text: text('perf.step.good'), act: act(GOOD) },
    { state: 'good-same-network', selector: '.po-path', text: text('perf.path.lan') },
    { state: 'direct', selector: '.po-path', text: () => `${t('perf.path.direct')} · UDP`, act: act({ ...GOOD, path: { kind: 'direct', transport: 'udp' } }) },
    { state: 'medium-internet', selector: '.po-link[data-bars="2"][data-rate=fair]', text: text('perf.step.fair'), act: act({ ...GOOD, link: { ...LINK, rttMs: 150, jitterMs: 12 }, path: { kind: 'net', transport: 'udp' } }) },
    { state: 'medium-internet', selector: '.po-path', text: text('perf.path.net') },
    { state: 'poor-relay', selector: '.po-link[data-bars="1"][data-rate=poor]', text: text('perf.step.poor'), act: act({ ...GOOD, link: { ...LINK, rttMs: 1320, jitterMs: 170, waitMs: 18_300 }, path: { kind: 'relay', transport: 'tcp' } }) },
    { state: 'poor-relay', selector: '.po-path', text: text('perf.path.relay') },
    { state: 'unknown', selector: '.po-path', text: text('perf.path.unknown'), act: act({ ...GOOD, path: { kind: 'unknown', transport: null } }) },
    { state: 'measuring', selector: '#perf-overlay[data-link] .po-link:not([data-rate])', text: '– ms', act: act({ ...GOOD, link: { ...LINK, rttMs: null, jitterMs: null, waitMs: 0 } }) },
    { state: 'waiting', selector: '#link-wait', text: text('online.link.waiting'), act: () => { show(GOOD); show({ ...GOOD, link: { ...LINK, waiting: true, waitMs: 1000, waitPhases: 2 } }); show({ ...GOOD, link: { ...LINK, waiting: true, waitMs: 1900, waitPhases: 2 } }); } },
    { state: 'frames-only', selector: '#perf-overlay:not([data-link]):not([hidden]) .po-path[hidden]', act: act(FRAMES) },
    { state: 'low-frame-rate', selector: '.po-fps[data-rate=poor]', text: '24 FPS', act: act({ ...GOOD, fps: 24, frameMs: 31.4 }) },
  ],
  async mount(fixture) {
    const svc = await serviceModel(fixture, { profile: true, sessionMode: 'online', matchPhase: 'play' });
    let offline = false, view: PerfView | null = GOOD;
    cloudOf(svc.ctx).economy = economyPorts(svc.ctx.session, { mode: () => (offline ? 'offline' : 'live') });
    const backdrop = await (await import('./canvas')).mountMatchBackdrop(fixture, svc.ctx);
    const [{ mountPerfOverlay }, { mountLinkStatus }, { scoreBlockBox }, { view: fitView }, { mountTiltHud }] = await Promise.all([
      import('../../../src/ui/screens/perf-overlay'), import('../../../src/ui/components/link-status'), import('../../../src/render/hud'), import('../../../src/render/view'), import('../../../src/ui/screens/tilt-hud'),
    ]);
    const tilt = mountTiltHud(() => {});
    let bottom = 0;
    const score = () => scoreBlockBox(fitView, undefined, backdrop.sets, backdrop.toolbar.bounds(), false, bottom);
    const link = mountLinkStatus(document.body, () => view?.link ?? FRAMES.link, score), overlay = mountPerfOverlay(document.body, {
      corner: () => false, limit: () => backdrop.toolbar.bounds()?.x, moved: next => { bottom = next; backdrop.line(next); },
    });
    show = (next, nextOffline = false) => {
      view = next; offline = nextOffline;
      backdrop.toolbar.update({ visible: true }); link.render(); overlay.render(view);
    };
    window.__perfView = show;
    window.__perfScore = score;
    window.__perfTilt = on => tilt.update(on, on);
    window.__perfLanguage = async lang => {
      const { loadLang, loadLateTexts, setLang } = await import('../../../src/i18n');
      await loadLang(lang); setLang(lang); await loadLateTexts(); show(view, offline);
    };
    show(GOOD);
  },
}, {
  ...decl('perf-history'), title: 'Last online match · curves and what went wrong', group: 'Screens',
  description: 'The popup behind the button on the online result board and in Settings, Display, while Performance overlay is on. It says in plain sentences when the connection was lost, the game stood still or the frame rate was low, over small curves of the frame rate and the delay. Without a stored match there is no button.',
  sources: [{ file: 'src/ui/screens/perf-overlay.ts', symbol: 'createPerfEntry', selector: '#perf-last' }],
  owners: ['perf-overlay'],
  capabilities: 'Three fixed matches of three minutes. No recorder and no device storage.',
  expectations: [
    { state: 'good', selector: '#perf-last .perf-none', text: text('perf.last.none'), act: openLast(PERF_HISTORIES.good) },
    { state: 'dropout', selector: '#perf-last li[data-event=lost]', text: () => t('perf.last.lost', { s: 12, time: '2:05' }), act: openLast(PERF_HISTORIES.dropout) },
    { state: 'dropout', selector: '#perf-last .perf-path + .perf-path', text: text('perf.path.relay') },
    { state: 'low-frame-rate', selector: '#perf-last li[data-event=slow]', text: () => t('perf.last.slow', { s: 8, time: '1:02' }), act: openLast(PERF_HISTORIES.slow) },
    { state: 'stood-still', selector: '#perf-last li[data-event=frozen]', text: () => t('perf.last.frozen', { s: 6, time: '0:40' }), act: openLast(PERF_HISTORIES.frozen) },
    { state: 'closed', selector: 'body:not(:has(#perf-last)) .perf-last-open', text: text('perf.last.open'), act: () => { closePopup(); history = PERF_HISTORIES.good; redraw(); } },
    { state: 'none', selector: '#perf-entry-host[hidden]', act: () => { closePopup(); history = null; redraw(); } },
  ],
  async mount(fixture) {
    const { createPerfEntry } = await import('../../../src/ui/screens/perf-overlay');
    const { loadLang, loadLateTexts, setLang } = await import('../../../src/i18n');
    const host = document.createElement('div');
    host.id = 'perf-entry-host'; host.hidden = true;
    specimen(fixture.card, t('screens.settings.fx.fps')).append(host);
    history = PERF_HISTORIES.good;
    const entry = createPerfEntry(document.body, () => history);
    redraw = () => entry.draw(host); closePopup = entry.close;
    window.__perfLanguage = async lang => { closePopup(); await loadLang(lang); setLang(lang); await loadLateTexts(); redraw(); };
    redraw();
  },
}];
