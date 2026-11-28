import './catalog.css';
import { cases, findCase, assertTracerCases } from './manifest';
import candidates from 'virtual:ui-library-candidates';
import { evaluateCoverage, caseDeclDrift } from './reconcile';
import { obligations as sourceObligations } from './obligations';
import type { CaseDecl, Obligation, FrameMessage, LibraryCase, StateVerification } from './types';
import { COMPLETE_LANGS, DEFAULT_LANG, isCompleteLang, LANGUAGES } from '../../src/i18n/registry';

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const target = document.getElementById(id);
  if (!target) throw new Error(`Catalog shell is missing #${id}`);
  return target as T;
}
assertTracerCases(cases);
const search = element<HTMLInputElement>('search');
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
let selected: LibraryCase = findCase(params.get('case')) ?? cases[0];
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
function updateSelection(): void {
  for (const button of element('case-list').querySelectorAll<HTMLButtonElement>('button')) {
    if (button.dataset.caseId === selected.id) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}
function list(): void {
  const root = element('case-list'); root.replaceChildren();
  const query = search.value.toLocaleLowerCase();
  const matches = cases.filter(item => [item.title, item.description, item.group, ...item.owners, ...item.states, ...item.sources.map(source => `${source.file} ${source.symbol}`)].join(' ').toLocaleLowerCase().includes(query));
  for (const group of ['Foundations', 'Controls', 'Feedback', 'Screens', 'Canvas']) {
    const members = matches.filter(item => item.group === group);
    if (!members.length) continue;
    const heading = document.createElement('h3'); heading.textContent = group; root.append(heading);
    for (const item of members) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = item.title;
      button.dataset.caseId = item.id;
      button.addEventListener('click', () => { button.focus({ preventScroll: true }); selected = item; render(); }); root.append(button);
    }
  }
  element('no-results').hidden = !!matches.length;
  updateSelection();
}
const addItem = (parent: HTMLElement, text: string, attrs: Record<string, string> = {}): HTMLLIElement => {
  const item = document.createElement('li'); item.textContent = text;
  for (const [name, value] of Object.entries(attrs)) item.setAttribute(name, value);
  parent.append(item); return item;
};
const declarations = Object.values(import.meta.glob<{ caseDecls: readonly CaseDecl[]; obligations?: readonly Obligation[] }>('./cases/*.decl.ts', { eager: true }));
const caseDecls = declarations.flatMap(group => group.caseDecls);
const obligations = [...sourceObligations, ...declarations.flatMap(group => group.obligations ?? [])];
function coverage(): void {
  const declared = cases.map(item => ({ id: item.id, states: item.states }));
  const drift = caseDeclDrift(caseDecls, declared);
  // Runtime evidence is per visit: only cases rendered here count as rendered, only fully passing ones as verified.
  const report = evaluateCoverage({ candidates, obligations, cases: declared, rendered, verified });
  const total = report.gaps.length + drift.length;
  const { counts } = report;
  const summary = element('coverage-summary');
  for (const [name, value] of Object.entries({ ...counts, gaps: total, drift: drift.length })) summary.dataset[name] = String(value);
  summary.textContent = `Strict coverage: ${total ? 'failing' : 'passing'} · discovered ${counts.discovered} source candidates · declared ${counts.declared} mapped (case + states exist) · rendered ${counts.rendered} in this visit · behavior verified ${counts.verified} in this visit · ${total} open gaps.`;
  element('coverage').textContent = `Open: ${total} source candidates, states or runtime proofs for this visit. Declared is not rendered, and rendered is not behavior verified; a case with several state frames counts as rendered when every frame rendered and as verified when every state passed. Counts are per source occurrence, never per file; no owner is claimed complete. Not yet done: the parity run against the running game, the maintainer consistency review across screens, and the library-first rule for new UI.`;
  const list = element('coverage-gaps'); list.replaceChildren();
  for (const gapItem of report.gaps) {
    const item = addItem(list, ` · ${gapItem.kind} · ${gapItem.detail}`, { 'data-kind': gapItem.kind, 'data-key': gapItem.key });
    const link = document.createElement('a'); link.href = `/${gapItem.key.split('#')[0]}?raw`; link.target = '_blank'; link.rel = 'noopener'; link.textContent = gapItem.key;
    item.prepend(link);
  }
  for (const line of drift) addItem(list, line, { 'data-kind': 'case-drift', 'data-key': 'cases/*.decl.ts' });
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
  frame.dataset.generation = String(generation);
  const frameParams = new URLSearchParams({ case: selected.id, locale: locale.value, generation: String(generation) });
  if (selected.presentation === 'atom') frameParams.set('sheet', 'white');
  if (state) frameParams.set('state', state);
  if (params.get('verify') === 'off') frameParams.set('verify', 'off');
  frame.dataset.url = new URL(`./frame.html?${frameParams}`, location.href).href;
  return frame;
}
function render(): void {
  if (document.activeElement instanceof HTMLElement && !element('preview').contains(document.activeElement)) shellFocus = document.activeElement;
  const nextParams = new URLSearchParams({ case: selected.id, locale: locale.value, viewport: viewport.value });
  if (view.value === 'whole') nextParams.set('view', 'whole');
  if (params.get('verify') === 'off') nextParams.set('verify', 'off');
  history.replaceState(null, '', `${location.pathname}?${nextParams}`);
  element('case-title').textContent = selected.title;
  element('case-description').textContent = selected.description;
  element('capabilities').textContent = selected.capabilities;
  element('frame-facts').textContent = '';
  element('owners').textContent = `Owning contexts: ${selected.owners.join(', ')}`;
  element('states').textContent = `Declared states: ${selected.states.join(', ')}. Inapplicable states are not synthesized.`;
  const sources = element('sources'); sources.replaceChildren();
  for (const source of selected.sources) {
    const item = document.createElement('li'), link = document.createElement('a');
    link.href = `/${source.file}?raw`; link.textContent = `${source.file} · ${source.symbol}`; link.target = '_blank'; link.rel = 'noopener';
    item.append(link, document.createTextNode(source.selector ? ` · ${source.selector}` : '')); sources.append(item);
  }
  const variants = element('variants'); variants.replaceChildren();
  for (const state of selected.states) {
    const item = addItem(variants, state, { 'data-state': state }), first = selected.sources[0];
    if (first) { const link = document.createElement('a'); link.href = `/${first.file}?raw`; link.target = '_blank'; link.rel = 'noopener'; link.textContent = ` · ${first.file}`; item.append(link); }
  }
  const later = element('obligations'); later.replaceChildren();
  for (const text of selected.obligations ?? ['No contextual obligation recorded for this case.']) addItem(later, text);
  element('expectations').replaceChildren();
  element('events').replaceChildren(); element('accessibility').replaceChildren(); element('diagnostics').textContent = '';
  element('preview-state').textContent = 'Loading';
  renderVerification = new Map();
  const stateCells = usesStateCells(selected);
  view.disabled = !selected.viewports && (selected.presentation !== 'atom' || selected.atomLayout === 'single-sheet');
  const preview = element('preview');
  preview.classList.toggle('cells', stateCells);
  ++generation;
  cellsOfRender = (stateCells ? selected.states : [null]).map(state => ({ frame: makeFrame(state), state, done: false, started: false }));
  if (stateCells) {
    preview.replaceChildren(...cellsOfRender.map(cell => {
      const figure = document.createElement('figure'), caption = document.createElement('figcaption');
      const size = selected.viewports?.[cell.state!];
      figure.dataset.state = cell.state!; caption.textContent = size ? `${cell.state!} · ${size.width}×${size.height}${size.insetBottom ? ` · bottom inset ${size.insetBottom}px` : ''}` : cell.state!;
      figure.append(caption, cell.frame); return figure;
    }));
  } else preview.replaceChildren(cellsOfRender[0].frame);
  startNext();
  updateSelection(); coverage();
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
    for (const text of message.accessibility) addItem(element('accessibility'), cell.state ? `[${cell.state}] ${text}` : text);
    if (!cellsOfRender.every(item => item.done) || cellsOfRender.some(item => item.failed)) return;
    element('preview-state').textContent = 'Rendered';
    rendered.add(selected.id);
    const results = (cellsOfRender[0].state ? selected.states.flatMap(state => renderVerification.get(state) ?? []) : renderVerification.get('') ?? []);
    for (const result of results) addItem(element('expectations'), `${result.state}: ${result.status}${result.failures.length ? ` — ${result.failures.join('; ')}` : ''}`, { 'data-state': result.state, 'data-status': result.status });
    // A case is behavior-verified only when every declared state has a passing expectation in every frame.
    if (results.length && results.every(result => result.status === 'pass')) verified.add(selected.id); else verified.delete(selected.id);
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
search.addEventListener('input', list);
locale.addEventListener('change', render); viewport.addEventListener('change', render); view.addEventListener('change', render);
element('reset').addEventListener('click', render);
list();
render();
