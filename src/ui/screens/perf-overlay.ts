import '../../styles/screens/perf-overlay.css';
import type { LinkPath } from '../../config/net';
import type { PerfEvent, PerfHistory, PerfSample } from '../../storage/perf-history';
import { getLang, t, type TextKey } from '../../i18n';
import { closeButton, closeLabel } from '../components/close-button';
import { filledBars, linkBars, linkQuality, type LinkView } from '../components/link-status';
import { mountModalPopup } from '../components/modal-popup';
import { esc } from '../dom';

/**
 * Performance overlay (#2967): the line above the score and the popup with the last online match. Fetched only once the switch is on
 * (`app/fps-overlay.ts`), with its styles and, as every late screen, after the late texts.
 */
export interface PerfView { fps: number; frameMs: number; link: LinkView; path: LinkPath }

const PATH_KEY: Record<LinkPath['kind'], TextKey> = { lan: 'perf.path.lan', direct: 'perf.path.direct', net: 'perf.path.net', relay: 'perf.path.relay', unknown: 'perf.path.unknown' };
const STEP_KEY = { good: 'perf.step.good', fair: 'perf.step.fair', poor: 'perf.step.poor' } as const;
const EVENT_KEY: Record<PerfEvent['kind'], TextKey> = { lost: 'perf.last.lost', frozen: 'perf.last.frozen', slow: 'perf.last.slow' };
const tenths = (ms: number): string => (ms / 1000).toLocaleString(getLang(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pathText = (p: LinkPath): string => t(PATH_KEY[p.kind]) + (p.transport ? ` · ${p.transport.toUpperCase()}` : '');
const clock = (ms: number): string => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** Space between the line and the toolbar beside it. */
const GAP = 6;

export interface PerfLinePorts {
  /** Left edge of what stands to the right of the line, in app-local CSS pixels: the toolbar, or the spectator count beside it. */
  limit(): number | undefined;
  /** The main menu is on screen: its top centre holds the profile and the logo, so the line goes under the profile button. */
  home(): boolean;
  /** Lower edge of the line when it changes; 0 while it is hidden. The score starts under it. */
  moved(bottom: number): void;
}

/**
 * The display itself: one line at the top centre, above the score (#3068). `render(null)` hides it. Where the line is too long for
 * the space, it leaves out values, the least important first. It writes only what changed, and it measures only when its space or
 * the length of a value changes, so two calls a second cost no frame.
 */
export function mountPerfOverlay(root: HTMLElement, ports: PerfLinePorts): { el: HTMLElement; render(view: PerfView | null): void } {
  const el = document.createElement('div');
  el.id = 'perf-overlay'; el.hidden = true;
  el.innerHTML = `<span class="po-fps"><span></span><span class="po-frame"></span></span><span class="po-link" hidden><svg viewBox="0 0 22 22" aria-hidden="true" focusable="false">${linkBars()}</svg><span><span class="po-step"></span><span class="po-delay"></span><span class="po-jitter"></span></span></span><span class="po-path" hidden><span></span><span class="po-transport"></span></span><span class="po-wait" hidden></span>`;
  root.append(el);
  const part = (name: string): HTMLElement => el.querySelector<HTMLElement>(name)!;
  const fps = part('.po-fps'), rate = part('.po-fps > span'), frame = part('.po-frame'), link = part('.po-link'), step = part('.po-step'), delay = part('.po-delay'),
    jitter = part('.po-jitter'), path = part('.po-path'), kind = part('.po-path > span'), transport = part('.po-transport'), wait = part('.po-wait');
  /** In the order in which they go. The frame rate, the bars and the delay always stay. */
  const optional = [wait, transport, jitter, frame, step, path];
  const write = (node: HTMLElement, text: string): void => { if (node.textContent !== text) node.textContent = text; };
  const mark = (node: HTMLElement, name: string, value: string | undefined): void => {
    if (node.dataset[name] === value) return;
    if (value === undefined) delete node.dataset[name]; else node.dataset[name] = value;
  };
  let space = '', length = '', bottom = 0;
  const report = (next: number): void => { if (next !== bottom) { bottom = next; ports.moved(next); } };
  function fit(online: boolean): void {
    const home = ports.home(), limit = ports.limit() ?? innerWidth, nextSpace = [home, limit, innerWidth, innerHeight, online, path.textContent].join();
    const nextLength = [rate, frame, step, delay, jitter, wait].map(node => node.textContent!.length).join();
    if (nextSpace === space && nextLength === length) return;
    // A value that went stays away until the space changes: a delay around 100 ms does not make the line blink.
    if (nextSpace !== space) for (const node of optional) node.hidden = !online && (node === wait || node === path);
    space = nextSpace; length = nextLength;
    mark(el, 'home', home ? '' : undefined);
    if (home) { report(0); return; }
    const room = 2 * (limit - GAP - innerWidth / 2);
    for (const node of optional) { if (el.offsetWidth <= room) break; node.hidden = true; }
    report(el.offsetTop + el.offsetHeight);
  }
  return {
    el,
    render(view) {
      if (el.hidden !== !view) el.hidden = !view;
      if (!view) { space = ''; report(0); return; }
      write(rate, `${view.fps} FPS`); write(frame, ` · ${view.frameMs.toFixed(1)} ms`);
      mark(fps, 'rate', view.fps >= 55 ? 'good' : view.fps >= 30 ? 'fair' : 'poor');
      const { active, rttMs, jitterMs, waitMs } = view.link;
      mark(el, 'link', active ? '' : undefined);
      if (link.hidden === active) link.hidden = !active;
      if (active) {
        const quality = linkQuality(rttMs, jitterMs);
        mark(link, 'rate', quality ?? undefined); mark(link, 'bars', quality ? String(filledBars(quality)) : undefined);
        write(step, quality ? `${t(STEP_KEY[quality])} · ` : '');
        write(delay, quality ? `${Math.round(rttMs!)} ms` : '– ms');
        write(jitter, quality && jitterMs !== null ? ` ± ${Math.round(jitterMs)} ms` : '');
        write(kind, t(PATH_KEY[view.path.kind])); write(transport, view.path.transport ? ` · ${view.path.transport.toUpperCase()}` : '');
        write(wait, t('perf.waited', { s: tenths(waitMs) }));
      }
      fit(active);
    },
  };
}

const W = 1000, H = 100;
/** One curve over the time of the match with the events behind it. The sentences below say the same, so the picture has no text of its own. */
function curve(h: PerfHistory, pick: (s: PerfSample) => number | null, floor: number, kinds: readonly PerfEvent['kind'][]): string {
  const length = Math.max(1, h.length), x = (at: number): string => (at / length * W).toFixed(1);
  // A 60 Hz screen counts 61 now and then: that alone does not stretch the scale.
  const top = Math.max(floor, Math.ceil(Math.max(0, ...h.samples.map(s => pick(s) ?? 0)) * .95 / floor * 2) / 2 * floor);
  let line = '', pen = false;
  for (const s of h.samples) {
    const v = pick(s);
    if (v !== null) line += `${pen ? 'L' : 'M'}${x(s.at)} ${(H - Math.min(1, v / top) * (H - 6) - 3).toFixed(1)}`;
    pen = v !== null;
  }
  const bands = h.events.filter(e => kinds.includes(e.kind)).map(e => `<rect data-event="${e.kind}" x="${x(e.at)}" y="0" width="${Math.max(8, e.ms / length * W).toFixed(1)}" height="${H}"/>`).join('');
  return `<div class="perf-chart" aria-hidden="true"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" focusable="false">${bands}<path d="${line}"/></svg>`
    + `<span class="pc-top">${top}</span><span class="pc-low">0</span><span class="pc-from">0:00</span><span class="pc-to">${clock(length)}</span></div>`;
}

const average = (values: readonly (number | null)[]): number | null => {
  const known = values.filter(v => v !== null);
  return known.length ? Math.round(known.reduce((sum, v) => sum + v, 0) / known.length) : null;
};

/** The body of the popup: what went wrong first, then the curves and the connection. */
export function perfHistoryHtml(h: PerfHistory): string {
  const p = (text: string, cls = ''): string => `<p${cls && ` class="${cls}"`}>${esc(text)}</p>`;
  const events = h.events.length
    ? `<ul>${h.events.map(e => `<li data-event="${e.kind}">${esc(t(EVENT_KEY[e.kind], { s: Math.max(1, Math.round(e.ms / 1000)), time: clock(e.at) }))}</li>`).join('')}</ul>`
    : p(t('perf.last.none'), 'perf-none');
  const ms = average(h.samples.map(s => s.rtt)), jitter = average(h.samples.map(s => s.jitter));
  const [first, ...later] = h.paths;
  return events
    + `<h2>${esc(t('perf.last.fps'))}</h2>${curve(h, s => s.fps, 60, ['slow', 'frozen'])}`
    + `<h2>${esc(t('perf.last.delay'))}</h2>${curve(h, s => s.rtt, 100, ['lost', 'frozen'])}`
    + p(first ? pathText(first) : '', 'perf-path') + later.map(x => p(t('perf.last.path', { time: clock(x.at), path: pathText(x) }), 'perf-path')).join('')
    + (ms === null ? '' : p(t('perf.last.average', { ms, jitter: jitter ?? 0 })))
    + p(t('perf.last.waited', { s: tenths(h.waited) }))
    + p(t('perf.last.keep'), 'perf-keep');
}

/**
 * The way to the last match, on the online result board and in Settings: `draw` puts one button into the screen's empty host, or hides
 * the host while there is nothing to show. It runs with every frame of the board. `close` takes an open popup away (a match began).
 */
export function createPerfEntry(root: HTMLElement, history: () => PerfHistory | null): { draw(host: HTMLElement): void; close(): void } {
  let open: { pop: HTMLElement; dispose(): void } | null = null;
  function show(opener: HTMLElement): void {
    const h = history();
    if (open || !h) return;
    const pop = document.createElement('div');
    pop.className = 'modal-pop perf-pop'; pop.id = 'perf-last'; pop.hidden = true;
    pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-modal', 'true'); pop.setAttribute('aria-labelledby', 'perf-last-title');
    pop.innerHTML = `<section class="board narrow"><div class="ptitle"><h1 id="perf-last-title">${esc(t('perf.last.title'))}</h1></div>
      <div class="board-body" tabindex="0">${perfHistoryHtml(h)}</div>
      ${closeButton('perf-last-close', 'screens.common.close')}</section>`;
    root.append(pop);
    const x = pop.querySelector<HTMLElement>('.pclose')!;
    closeLabel(x).textContent = t('screens.common.close');
    const popup = mountModalPopup({ pop, host: root, opener, closeButton: x });
    const closed = new MutationObserver(() => { if (pop.hidden) dispose(); });
    const dispose = (): void => { closed.disconnect(); popup.dispose(); pop.remove(); if (open?.pop === pop) open = null; };
    open = { pop, dispose };
    popup.open();
    closed.observe(pop, { attributes: true, attributeFilter: ['hidden'] });
  }
  return {
    draw(host) {
      const shown = history() !== null;
      if (host.hidden === shown) host.hidden = !shown;
      if (!shown) return;
      let button = host.querySelector('button');
      if (!button) {
        button = document.createElement('button');
        button.type = 'button'; button.className = 'btn perf-last-open';
        button.setAttribute('aria-haspopup', 'dialog'); button.setAttribute('aria-expanded', 'false');
        const opener = button;
        button.addEventListener('click', () => show(opener));
        host.classList.add('perf-entry'); host.append(button);
      }
      const label = t('perf.last.open');
      if (button.textContent !== label) button.textContent = label;
    },
    close() { open?.dispose(); },
  };
}
