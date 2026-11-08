import './catalog.css';
import { cases, findCase, assertTracerCases } from './manifest';
import candidates from 'virtual:ui-library-candidates';
import { evaluateCoverage, caseDeclDrift } from './reconcile';
import { obligations, caseDecls } from './obligations';
import type { FrameMessage, LibraryCase } from './types';

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const target = document.getElementById(id);
  if (!target) throw new Error(`Catalog shell is missing #${id}`);
  return target as T;
}
assertTracerCases(cases);
const search = element<HTMLInputElement>('search');
const locale = element<HTMLSelectElement>('locale');
const viewport = element<HTMLSelectElement>('viewport');
const params = new URLSearchParams(location.search);
locale.value = params.get('locale') === 'en' ? 'en' : 'de';
if (Array.from(viewport.options).some(option => option.value === params.get('viewport'))) viewport.value = params.get('viewport')!;
let selected: LibraryCase = findCase(params.get('case')) ?? cases[0];
let generation = 0;
let active: HTMLIFrameElement | null = null;
const rendered = new Set<string>(), verified = new Set<string>();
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
      button.setAttribute('aria-current', String(item === selected));
      button.addEventListener('click', () => { selected = item; render(); }); root.append(button);
    }
  }
  element('no-results').hidden = !!matches.length;
}
const addItem = (parent: HTMLElement, text: string, attrs: Record<string, string> = {}): HTMLLIElement => {
  const item = document.createElement('li'); item.textContent = text;
  for (const [name, value] of Object.entries(attrs)) item.setAttribute(name, value);
  parent.append(item); return item;
};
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
  element('coverage').textContent = `Missing: ${total} source candidates, states or runtime proofs. Declared is not rendered, and rendered is not behavior verified. Visual parity against the running game: not yet verified. Counts are per source occurrence, never per file; no owner is claimed complete. T3–T6 close the rest; joint review/governance awaits T7.`;
  const list = element('coverage-gaps'); list.replaceChildren();
  for (const gapItem of report.gaps) {
    const item = addItem(list, ` · ${gapItem.kind} · ${gapItem.detail}`, { 'data-kind': gapItem.kind, 'data-key': gapItem.key });
    const link = document.createElement('a'); link.href = `/${gapItem.key.split('#')[0]}?raw`; link.target = '_blank'; link.rel = 'noopener'; link.textContent = gapItem.key;
    item.prepend(link);
  }
  for (const line of drift) addItem(list, line, { 'data-kind': 'case-drift', 'data-key': 'obligations.ts' });
}
function render(): void {
  const nextParams = new URLSearchParams({ case: selected.id, locale: locale.value, viewport: viewport.value });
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
  active?.remove();
  const frame = document.createElement('iframe'); frame.title = 'Production UI preview';
  // allow-forms lets production submit handlers run; the frame CSP (form-action 'none') still blocks any real form navigation.
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
  // Navigation/download/clipboard/popup permissions are deliberately not granted to previews.
  frame.setAttribute('allow', "clipboard-write 'none'; clipboard-read 'none'");
  const [width, height] = viewport.value.split('x'); frame.width = width; frame.height = height;
  frame.dataset.generation = String(++generation);
  const frameParams = new URLSearchParams({ case: selected.id, locale: locale.value, generation: String(generation) });
  if (params.get('verify') === 'off') frameParams.set('verify', 'off');
  frame.src = new URL(`./frame.html?${frameParams}`, location.href).href;
  active = frame; element('preview').replaceChildren(frame);
  list(); coverage();
}
window.addEventListener('message', event => {
  if (event.origin !== location.origin || event.source !== active?.contentWindow) return;
  const data: unknown = event.data;
  if (!data || typeof data !== 'object' || !('channel' in data) || data.channel !== 'wb-ui-library' || !('generation' in data) || data.generation !== String(generation)) return;
  const message = data as FrameMessage;
  if (message.type === 'rendered') {
    element('preview-state').textContent = 'Rendered'; element('frame-facts').textContent = message.facts;
    rendered.add(selected.id);
    for (const result of message.verification) addItem(element('expectations'), `${result.state}: ${result.status}${result.failures.length ? ` — ${result.failures.join('; ')}` : ''}`, { 'data-state': result.state, 'data-status': result.status });
    // A case is behavior-verified only when every declared state has a passing expectation.
    if (message.verification.length && message.verification.every(result => result.status === 'pass')) verified.add(selected.id); else verified.delete(selected.id);
    coverage();
    for (const text of message.accessibility) { const item = document.createElement('li'); item.textContent = text; element('accessibility').append(item); }
  } else if (message.type === 'event') {
    const item = document.createElement('li'); item.textContent = `${message.event.name}${message.event.value === undefined ? '' : `: ${JSON.stringify(message.event.value)}`}`;
    element('events').append(item);
  } else if (message.type === 'error') {
    element('preview-state').textContent = 'Error'; element('diagnostics').textContent += `${message.error}\n`;
  }
});
search.addEventListener('input', list);
locale.addEventListener('change', render); viewport.addEventListener('change', render);
element('reset').addEventListener('click', render);
render();
