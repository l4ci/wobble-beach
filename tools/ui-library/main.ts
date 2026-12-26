import './catalog.css';
import { mountNavigation } from './navigation';
import { mountPreviewSizing, wrapFrame } from './preview-size';
import { cases, findCase, assertTracerCases } from './manifest';
import candidates from 'virtual:ui-library-candidates';
import { soundCoverageGaps } from './sound-catalog';
import { evaluateCoverage } from './reconcile';
import { obligations as sourceObligations } from './obligations';
import type { Obligation, FrameMessage, LibraryCase, StateVerification } from './types';
import { COMPLETE_LANGS, DEFAULT_LANG, isCompleteLang, LANGUAGES } from '../../src/i18n/registry';

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const target = document.getElementById(id);
  if (!target) throw new Error(`Catalog shell is missing #${id}`);
  return target as T;
}
assertTracerCases(cases);
const preview = element('preview');
const fit = element<HTMLInputElement>('fit');
const sizePreview = mountPreviewSizing(preview, fit);
const checks = element('check-summary');
const locale = element<HTMLSelectElement>('locale');
const viewport = element<HTMLSelectElement>('viewport');
const view = element<HTMLSelectElement>('view');
const params = new URLSearchParams(location.search);
locale.replaceChildren(...COMPLETE_LANGS.map(code => {
  const language = LANGUAGES.find(entry => entry.code === code)!;
  return new Option(`${language.name}${language.public ? '' : ' (preview)'}`, code);
}));
const requestedLocale = params.get('locale');
locale.value = isCompleteLang(requestedLocale) ? requestedLocale : DEFAULT_LANG;
if (Array.from(viewport.options).some(option => option.value === params.get('viewport'))) viewport.value = params.get('viewport')!;
if (params.get('view') === 'whole') view.value = 'whole';
fit.checked = params.get('fit') !== 'off';
let selected: LibraryCase = findCase(params.get('case')) ?? findCase('home-profile') ?? cases[0];
let generation = 0;
// State verifiers may focus controls inside their frame. Keep the user's place in
// the shell, but release it when they deliberately enter a preview.
let shellFocus: HTMLElement | null = null;
const releaseShellFocus = (event: Event): void => { if (event.isTrusted) shellFocus = null; };
document.addEventListener('focusin', event => {
  if (event.target instanceof HTMLElement && !element('preview').contains(event.target)) shellFocus = event.target;
});
document.addEventListener('pointerdown', releaseShellFocus, true);
document.addEventListener('keydown', event => { if (event.key === 'Tab') releaseShellFocus(event); }, true);
function restoreShellFocus(frame: HTMLIFrameElement): void {
  if (shellFocus?.isConnected && document.activeElement === frame) shellFocus.focus({ preventScroll: true });
}
/** One state frame per declared state for atoms; compositions, single-sheet atoms and the whole-case view use one frame. */
interface Cell { frame: HTMLIFrameElement; state: string | null; done: boolean; started: boolean; failed?: boolean }
/** Cells load one after the other, so a dialog or focus in one frame is never disturbed by a sibling's focus calls. */
function startNext(): void {
  const next = cellsOfRender.find(item => !item.started);
  if (next) { next.started = true; next.frame.src = next.frame.dataset.url!; }
}
let cellsOfRender: Cell[] = [];
let renderVerification = new Map<string, StateVerification[]>();
const usesStateCells = (item: LibraryCase) => (!!item.viewports || item.presentation === 'atom' && item.atomLayout !== 'single-sheet') && view.value !== 'whole';
const rendered = new Set<string>(), verified = new Set<string>();
const addItem = (parent: HTMLElement, text: string, attrs: Record<string, string> = {}): HTMLLIElement => {
  const item = document.createElement('li'); item.textContent = text;
  for (const [name, value] of Object.entries(attrs)) item.setAttribute(name, value);
  parent.append(item); return item;
};
const declarations = Object.values(import.meta.glob<{ obligations?: readonly Obligation[] }>('./cases/*.decl.ts', { eager: true }));
const obligations = [...sourceObligations, ...declarations.flatMap(group => group.obligations ?? [])];
function sourceLabel(key: string, text: string): HTMLElement {
  // Static previews ship compiled assets only. Raw files are available on the development server.
  const label = document.createElement(import.meta.env.DEV ? 'a' : 'code');
  label.textContent = text;
  if (label instanceof HTMLAnchorElement) {
    label.href = `/${key.split('#')[0]}?raw`;
    label.target = '_blank';
    label.rel = 'noopener';
  }
  return label;
}
function coverage(): void {
  // Runtime evidence is per visit: only cases rendered here count as rendered, only fully passing ones as verified.
  const report = evaluateCoverage({ candidates, obligations, cases, rendered, verified });
  report.gaps.push(...soundCoverageGaps());
  const total = report.gaps.length;
  const { counts } = report;
  const summary = element('coverage-summary');
  for (const [name, value] of Object.entries({ ...counts, gaps: total })) summary.dataset[name] = String(value);
  const unopened = counts.declared - counts.rendered;
  const unverified = counts.rendered - counts.verified;
  const issues = total - unopened - unverified;
  summary.textContent = `${counts.discovered} source entries found, ${counts.declared} mapped. This visit has rendered ${counts.rendered} and verified ${counts.verified}.`;
  element('coverage').textContent = `${unopened} awaiting previews, ${unverified} awaiting verification, ${issues} mapping issues. Each entry needs all its cases to render and all their states to pass.`;
  const list = element('coverage-gaps'); list.replaceChildren();
  if (!element<HTMLDetailsElement>('gaps').open) return;
  for (const gapItem of report.gaps) {
    const item = addItem(list, ` · ${gapItem.kind} · ${gapItem.detail}`, { 'data-kind': gapItem.kind, 'data-key': gapItem.key });
    item.prepend(sourceLabel(gapItem.key, gapItem.key));
  }
}
/** Specimen cells are narrow by default; compositions keep the desktop viewport. A cell is resized to its content once it rendered. */
function frameSize(): [string, string] {
  if (viewport.value !== 'auto') { const [width, height] = viewport.value.split('x'); return [width, height]; }
  return usesStateCells(selected) ? ['360', String(selected.cellHeight ?? 160)] : ['1280', '800'];
}
function makeFrame(state: string | null): HTMLIFrameElement {
  const frame = document.createElement('iframe'); frame.title = 'Production UI preview';
  frame.addEventListener('load', () => {
    frame.contentDocument?.addEventListener('pointerdown', releaseShellFocus, true);
    frame.contentDocument?.addEventListener('keydown', releaseShellFocus, true);
  });
  if (state) frame.setAttribute('aria-label', `${selected.title} · ${state}`);
  // allow-forms lets production submit handlers run; the frame CSP (form-action 'none') still blocks any real form navigation.
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
  // Navigation/download/clipboard/popup permissions are deliberately not granted to previews.
  frame.setAttribute('allow', "clipboard-write 'none'; clipboard-read 'none'");
  const size = state ? selected.viewports?.[state] : undefined;
  [frame.width, frame.height] = size ? [String(size.width), String(size.height)] : frameSize();
  if (selected.fluidSize && viewport.value === 'auto') frame.dataset.fluid = '';
  frame.dataset.generation = String(generation);
  const frameParams = new URLSearchParams({ case: selected.id, locale: locale.value, generation: String(generation) });
  if (selected.presentation === 'atom') frameParams.set('sheet', 'white');
  if (state) frameParams.set('state', state);
  if (params.get('verify') === 'off') frameParams.set('verify', 'off');
  frame.dataset.url = new URL(`./frame.html?${frameParams}`, location.href).href;
  return frame;
}
function updateUrl(): void {
  const nextParams = new URLSearchParams({ case: selected.id, locale: locale.value, viewport: viewport.value });
  if (view.value === 'whole') nextParams.set('view', 'whole');
  if (params.get('verify') === 'off') nextParams.set('verify', 'off');
  if (!fit.checked) nextParams.set('fit', 'off');
  element<HTMLAnchorElement>('assets').href = `?case=registry-items&locale=${locale.value}`;
  element<HTMLAnchorElement>('sounds').href = `?case=sounds&locale=${locale.value}`;
  history.replaceState(null, '', `${location.pathname}?${nextParams}`);
}

function render(): void {
  if (document.activeElement instanceof HTMLElement && !preview.contains(document.activeElement)) shellFocus = document.activeElement;
  updateUrl();
  element('case-title').textContent = selected.title;
  element('case-id').textContent = selected.id;
  element('case-description').textContent = selected.description;
  element('capabilities').textContent = selected.capabilities;
  element('frame-facts').textContent = '';
  element('owners').textContent = `Owning contexts: ${selected.owners.join(', ')}`;
  const sources = element('sources'); sources.replaceChildren();
  for (const source of selected.sources) {
    const item = document.createElement('li');
    const link = sourceLabel(source.file, `${source.file} · ${source.symbol}`);
    item.append(link, document.createTextNode(source.selector ? ` · ${source.selector}` : '')); sources.append(item);
  }
  const later = element('obligations'); later.replaceChildren();
  for (const text of selected.obligations ?? []) addItem(later, text);
  checks.textContent = '';
  delete checks.dataset.result;
  element('expectations').replaceChildren();
  element('events').replaceChildren(); element('accessibility').replaceChildren(); element('diagnostics').textContent = '';
  element('preview-state').textContent = 'Loading';
  renderVerification = new Map();
  const stateCells = usesStateCells(selected);
  view.disabled = !selected.viewports && (selected.presentation !== 'atom' || selected.atomLayout === 'single-sheet');
  element('view-control').hidden = view.disabled;
  viewport.options[0].text = selected.fluidSize ? 'Auto (fit panel)' : stateCells ? (selected.viewports ? 'Case sizes' : 'Auto (360 wide)') : 'Auto (1280×800)';
  fit.parentElement!.hidden = !!selected.fluidSize && viewport.value === 'auto';
  viewport.disabled = stateCells && !!selected.viewports && selected.states.every(state => selected.viewports?.[state]);
  preview.scrollLeft = 0;
  preview.classList.toggle('cells', stateCells);
  ++generation;
  cellsOfRender = (stateCells ? selected.states : [null]).map(state => ({ frame: makeFrame(state), state, done: false, started: false }));
  if (stateCells) {
    preview.replaceChildren(...cellsOfRender.map(cell => {
      const figure = document.createElement('figure'), caption = document.createElement('figcaption');
      const size = selected.viewports?.[cell.state!];
      figure.dataset.state = cell.state!; caption.textContent = size ? `${cell.state!} · ${size.width}×${size.height}${size.insetBottom ? ` · bottom inset ${size.insetBottom}px` : ''}${size.insetSides ? ` · side insets ${size.insetSides}px` : ''}` : cell.state!;
      figure.append(caption, wrapFrame(cell.frame)); return figure;
    }));
  } else preview.replaceChildren(wrapFrame(cellsOfRender[0].frame));
  sizePreview();
  startNext();
}
window.addEventListener('message', event => {
  if (event.origin !== location.origin) return;
  const cell = cellsOfRender.find(item => item.frame.contentWindow === event.source);
  const data: unknown = event.data;
  if (!cell || !data || typeof data !== 'object' || !('channel' in data) || data.channel !== 'wb-ui-library' || !('generation' in data) || data.generation !== String(generation)) return;
  const message = data as FrameMessage;
  if (message.type === 'rendered') {
    restoreShellFocus(cell.frame);
    cell.done = true; startNext(); renderVerification.set(cell.state ?? '', message.verification);
    if (cell === cellsOfRender[0]) element('frame-facts').textContent = message.facts;
    // Atom cells grow to their content; fixed-position specimens keep the minimum height.
    if (cell.state && !selected.viewports?.[cell.state]) cell.frame.height = String(Math.min(Math.max(message.height + 2, Number(cell.frame.height)), 900));
    else if (selected.presentation === 'atom' && selected.atomLayout === 'single-sheet' && selected.fitContent) {
      cell.frame.height = String(Math.max(message.height + 2, Number(cell.frame.height)));
    }
    sizePreview();
    for (const text of message.accessibility) addItem(element('accessibility'), cell.state ? `[${cell.state}] ${text}` : text);
    if (!cellsOfRender.every(item => item.done) || cellsOfRender.some(item => item.failed)) return;
    element('preview-state').textContent = 'Rendered';
    rendered.add(selected.id);
    const results = (cellsOfRender[0].state ? selected.states.flatMap(state => renderVerification.get(state) ?? []) : renderVerification.get('') ?? []);
    const states = element('expectations');
    for (const result of results) {
      const label = result.status === 'pass' ? result.state : `${result.state} — ${result.failures.join('; ') || 'No check defined'}`;
      addItem(states, label, { 'data-state': result.state, 'data-status': result.status });
    }
    const passed = results.filter(result => result.status === 'pass').length;
    const failed = results.filter(result => result.status === 'fail').length;
    if (!results.length) for (const state of selected.states) addItem(states, state, { 'data-state': state });
    checks.textContent = !results.length ? 'Checks off' : failed ? `${failed} failed` : `${passed}/${selected.states.length} passed`;
    const complete = passed > 0 && passed === selected.states.length;
    checks.dataset.result = failed ? 'fail' : complete ? 'pass' : 'unchecked';
    if (complete) verified.add(selected.id); else verified.delete(selected.id);
    coverage();
  } else if (message.type === 'event') {
    const item = document.createElement('li'); item.textContent = `${message.event.name}${message.event.value === undefined ? '' : `: ${JSON.stringify(message.event.value)}`}`;
    element('events').append(item);
  } else if (message.type === 'error') {
    restoreShellFocus(cell.frame);
    if (!cell.done) { cell.done = true; cell.failed = true; startNext(); }
    element('preview-state').textContent = 'Error'; element('diagnostics').textContent += `${message.error}\n`;
  }
});
element('gaps').addEventListener('toggle', coverage);
fit.addEventListener('change', updateUrl);
locale.addEventListener('change', render); viewport.addEventListener('change', render); view.addEventListener('change', render);
element('reset').addEventListener('click', render);
mountNavigation(cases, selected, item => { selected = item; render(); });
coverage();
render();
