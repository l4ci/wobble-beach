import type { LibraryCase } from './types';

const groups: LibraryCase['group'][] = ['Foundations', 'Assets', 'Controls', 'Feedback', 'Screens', 'Canvas'];

/** Build the catalog from the manifest. Selecting a case keeps the buttons and their focus intact. */
export function mountNavigation(cases: readonly LibraryCase[], initial: LibraryCase, select: (item: LibraryCase) => void): void {
  const browser = document.querySelector<HTMLDetailsElement>('#browser')!;
  const search = document.querySelector<HTMLInputElement>('#search')!;
  const list = document.getElementById('case-list')!;
  const results = document.getElementById('results')!;
  const narrow = matchMedia('(max-width: 800px)');
  let selected = initial;

  function button(item: LibraryCase, prefix = ''): HTMLButtonElement {
    const node = document.createElement('button');
    node.type = 'button';
    node.textContent = item.title.slice(prefix.length);
    node.title = item.id;
    node.dataset.caseId = item.id;
    if (item === selected) node.setAttribute('aria-current', 'page');
    node.addEventListener('click', () => {
      selected = item;
      list.querySelector('[aria-current]')?.removeAttribute('aria-current');
      node.setAttribute('aria-current', 'page');
      if (narrow.matches) browser.open = false;
      const target = narrow.matches ? browser.querySelector('summary')! : node;
      target.focus({ preventScroll: true });
      select(item);
      window.scrollTo(0, 0);
    });
    return node;
  }

  function section(name: string, items: LibraryCase[], nested = false): HTMLDetailsElement {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    const title = document.createElement(nested ? 'strong' : 'h3');
    const count = document.createElement('span');
    title.textContent = name;
    count.textContent = String(items.length);
    summary.append(title, count);
    details.open = items.includes(selected);
    details.append(summary);
    return details;
  }

  // Screen titles share a "Home · …" or "Wardrobe · …" prefix. Keep standalone titles as direct links.
  function screens(parent: HTMLElement, items: LibraryCase[]): void {
    const families = new Map<string, LibraryCase[]>();
    for (const item of items) {
      const [name] = item.title.split(' · ');
      if (!families.has(name)) families.set(name, []);
      families.get(name)!.push(item);
    }
    for (const [name, members] of [...families].sort(([a], [b]) => a.localeCompare(b, 'en'))) {
      if (members.length === 1) { parent.append(button(members[0])); continue; }
      const family = section(name, members, true);
      const prefix = name + ' · ';
      for (const item of members) family.append(button(item, item.title.startsWith(prefix) ? prefix : ''));
      parent.append(family);
    }
  }

  const index = cases.map(item => ({
    item,
    name: [item.title, item.id, item.id.replaceAll('-', ' ')].join(' ').toLowerCase(),
    context: [item.description, item.group, ...item.owners, ...item.states,
      ...item.sources.map(source => `${source.file} ${source.symbol}`)].join(' ').toLowerCase(),
  }));

  function revealSelection(): void {
    const current = list.querySelector('[aria-current]');
    if (!current || !browser.open) return;
    const top = current.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (top < 80 || top + current.clientHeight > list.clientHeight) list.scrollTop += top - list.clientHeight / 2;
  }

  function refresh(): void {
    list.replaceChildren();
    list.scrollTop = 0;
    const query = search.value.trim().toLowerCase().replace(/\s+/g, ' ');
    if (query) {
      const exact = cases.find(item => item.id === query);
      const matches = exact ? [exact] : index
        .filter(row => row.name.includes(query) || row.context.includes(query))
        .sort((a, b) => Number(b.name.startsWith(query)) - Number(a.name.startsWith(query))
          || Number(b.name.includes(query)) - Number(a.name.includes(query)))
        .map(row => row.item);
      results.textContent = matches.length ? `${matches.length} ${matches.length === 1 ? 'result' : 'results'}` : 'No matches. Try a shorter name or case ID.';
      for (const item of matches) list.append(button(item));
      return;
    }
    results.textContent = `${cases.length} cases`;
    for (const group of groups) {
      const members = cases.filter(item => item.group === group);
      const parent = section(group, members);
      if (group === 'Screens') screens(parent, members);
      else for (const item of members) parent.append(button(item));
      list.append(parent);
    }
    revealSelection();
  }

  const resize = () => { browser.open = !narrow.matches; };
  narrow.addEventListener('change', resize);
  browser.addEventListener('toggle', revealSelection);
  search.addEventListener('input', refresh);
  search.addEventListener('keydown', event => {
    if (event.isComposing) return;
    const first = list.querySelector<HTMLButtonElement>('button');
    if (event.key === 'Enter' && search.value.trim()) first?.click();
    if (event.key === 'ArrowDown' && search.value.trim()) { event.preventDefault(); first?.focus(); }
    if (event.key === 'Escape') { event.preventDefault(); search.value = ''; refresh(); }
  });
  document.addEventListener('keydown', event => {
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    event.preventDefault();
    browser.open = true;
    search.focus();
    search.select();
  });
  resize();
  refresh();
}
