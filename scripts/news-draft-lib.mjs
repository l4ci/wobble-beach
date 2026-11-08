// Pure helpers for the news draft release step. No fs, no Date.

// Bullets whose text matches any of these (case-insensitive, word start) are
// internal and collapse into one generic line in the public post.
export const INTERNAL_KEYWORDS = [
  'security', 'secure', 'vulnerab', 'csp', 'cors', 'csrf', 'xss', 'cookie', 'rate limit', 'rate-limit',
  'server', 'api', 'endpoint', 'deploy', 'infrastructure', 'caddy', 'docker', 'compose', 'nginx',
  'database', 'postgres', 'sql', 'migration', 'migrate', 'cache', 'cdn', 'latency', 'websocket', 'proxy',
];

const GENERIC = {
  en: 'Security, performance and server optimisations.',
  de: 'Sicherheit, Performance und Server-Optimierungen.',
};
const HEADINGS = {
  en: { New: 'New', Changed: 'Changed', Fixed: 'Fixed' },
  de: { New: 'Neu', Changed: 'Geändert', Fixed: 'Behoben' },
};
const SECTION_NAMES = ['New', 'Changed', 'Fixed'];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const INTERNAL_RE = new RegExp(`\\b(?:${INTERNAL_KEYWORDS.map(esc).join('|')})`, 'i');

export function parseNewestSection(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => /^## v\d+\.\d+\.\d+ — \d{4}-\d{2}-\d{2}\s*$/.test(l));
  if (start < 0) throw new Error('No "## vX.Y.Z — YYYY-MM-DD" section found in changelog');
  const [, version, date] = lines[start].match(/^## v(\d+\.\d+\.\d+) — (\d{4}-\d{2}-\d{2})/);
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end < 0) end = lines.length;
  const sections = { New: [], Changed: [], Fixed: [] };
  const intro = [];
  let current = null; // null = intro, false = ignored section, else name
  for (const line of lines.slice(start + 1, end)) {
    const h = line.match(/^### (.+?)\s*$/);
    if (h) { current = SECTION_NAMES.includes(h[1]) ? h[1] : false; continue; }
    if (current === null) { if (line.trim()) intro.push(line.trim()); continue; }
    if (current === false) continue;
    const b = line.match(/^- (.*)$/);
    if (b) sections[current].push(b[1].trim());
    else if (/^\s+\S/.test(line) && sections[current].length) sections[current][sections[current].length - 1] += ` ${line.trim()}`;
  }
  return { version, date, intro: intro.join(' '), sections };
}

const firstSentence = (s) => (s.split(/(?<=[.!?])\s+/)[0] ?? s).trim();
const stripEnd = (s) => s.replace(/[.!?:;,\s]+$/, '');

function shorten(bullet) {
  const bold = bullet.match(/^\*\*(.+?)\*\*/);
  return stripEnd((bold ? bold[1] : firstSentence(bullet)).replace(/`/g, ''));
}

export function collapseInternal(bullets, lang = 'en') {
  const kept = [];
  let internal = false;
  for (const b of bullets) {
    if (INTERNAL_RE.test(b)) internal = true;
    else kept.push(shorten(b));
  }
  return internal ? [...kept, GENERIC[lang]] : kept;
}

function trimExtract(intro, max = 140) {
  const s = firstSentence(intro);
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : cut.length).replace(/[,;:\s]+$/, '')}…`;
}

export function draftEntry(parsed) {
  const { version, date, intro, sections } = parsed;
  const headline = `Wobble Beach v${version} — ${date}`;
  // Collapse across all sections so the generic line appears once, in the last non-empty section.
  const internalAnywhere = SECTION_NAMES.some((n) => sections[n].some((b) => INTERNAL_RE.test(b)));
  const lastNonEmpty = [...SECTION_NAMES].reverse().find((n) => sections[n].some((b) => !INTERNAL_RE.test(b)));
  const body = (lang) => {
    const parts = [];
    for (const name of SECTION_NAMES) {
      const items = sections[name].filter((b) => !INTERNAL_RE.test(b)).map(shorten);
      if (internalAnywhere && (name === lastNonEmpty || (!lastNonEmpty && name === 'Fixed'))) items.push(GENERIC[lang]);
      if (items.length) parts.push(`## ${HEADINGS[lang][name]}\n\n${items.map((i) => `- ${i}`).join('\n')}`);
    }
    return parts.join('\n\n');
  };
  const text = (lang) => ({ headline, extract: trimExtract(intro), body: body(lang) });
  return { id: `v${version.replace(/\./g, '-')}`, date, en: text('en'), de: text('de') };
}

const q = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, '\\n')}'`;

export function renderEntryTs(entry) {
  const block = (key, t) => [
    `    ${key}: {`,
    `      headline: ${q(t.headline)},`,
    `      extract: ${q(t.extract)},`,
    `      body: ${q(t.body)},`,
    '    },',
  ];
  return [
    '  {',
    `    id: ${q(entry.id)},`,
    `    date: ${q(entry.date)},`,
    ...block('en', entry.en),
    '    // TODO: translate the de block (copied from en)',
    ...block('de', entry.de),
    '  },',
  ].join('\n');
}
