import './catalog.css';
import { cases, findCase, assertTracerCases } from './manifest';
import { discoveredFiles, inventoryRevision } from './inventory';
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
const rendered = new Set<string>();
function list(): void {
  const root = element('case-list'); root.replaceChildren();
  const query = search.value.toLocaleLowerCase();
  const matches = cases.filter(item => [item.title, item.description, item.group, ...item.owners, ...item.states, ...item.sources.map(source => `${source.file} ${source.symbol}`)].join(' ').toLocaleLowerCase().includes(query));
  for (const group of ['Controls', 'Screens', 'Canvas']) {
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
function coverage(): void {
  const owners = new Set(cases.flatMap(item => item.sources.map(source => source.file)));
  element('coverage').textContent = `${discoveredFiles.length} source files discovered at ${inventoryRevision.slice(0, 8)} (snapshot, not an exhaustive state scan). ${owners.size} source files referenced by ${cases.length} declared tracer cases. ${rendered.size} cases rendered in this visit. Behavior evidence: separate test:ui-library run; visual parity: not yet verified. Missing full family/state mappings: ${discoveredFiles.length} files, including partial tracer owners. No source owner is claimed complete. All remaining screens, overlays, assets and variation intersections await T2–T6; joint review/governance awaits T7.`;
}
const gaps = element('gaps');
for (const file of discoveredFiles) { const item = document.createElement('li'); item.textContent = `${file} — missing complete family/state coverage`; gaps.append(item); }
function render(): void {
  const nextParams = new URLSearchParams({ case: selected.id, locale: locale.value, viewport: viewport.value });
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
  element('events').replaceChildren(); element('accessibility').replaceChildren(); element('diagnostics').textContent = '';
  element('preview-state').textContent = 'Loading';
  active?.remove();
  const frame = document.createElement('iframe'); frame.title = 'Production UI preview';
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
  // Navigation/download/clipboard/popup permissions are deliberately not granted to previews.
  frame.setAttribute('allow', "clipboard-write 'none'; clipboard-read 'none'");
  const [width, height] = viewport.value.split('x'); frame.width = width; frame.height = height;
  frame.dataset.generation = String(++generation);
  const frameParams = new URLSearchParams({ case: selected.id, locale: locale.value, generation: String(generation) });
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
    rendered.add(selected.id); coverage();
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
