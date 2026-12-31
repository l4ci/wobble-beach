// Pure helpers for the news draft release step. No fs, no Date.

// Bullets whose text matches any of these (case-insensitive, word start) are
// internal and collapse into one generic line in the public post.
export const INTERNAL_KEYWORDS = [
  'security', 'secure', 'vulnerab', 'csp', 'cors', 'csrf', 'xss', 'cookie', 'rate limit', 'rate-limit',
  'server', 'api', 'endpoint', 'deploy', 'infrastructure', 'caddy', 'docker', 'compose', 'nginx',
  'database', 'postgres', 'sql', 'migration', 'migrate', 'cache', 'cdn', 'latency', 'websocket', 'proxy',
  'auth', 'token', 'password', 'session', 'exploit', 'hardening', 'betrieb', 'infrastruktur',
];

const GENERIC = {
  en: 'Security, performance and server optimisations.',
  de: 'Sicherheit, Performance und Server-Optimierungen.',
};
// Published section names, in the fixed order of the news format (docs/release.md): New, Improved, Fixed.
// `Changed` is the internal key of the changelog's "Changed" section.
const HEADINGS = {
  en: { New: 'New', Changed: 'Improved', Fixed: 'Fixed' },
  de: { New: 'Neu', Changed: 'Verbessert', Fixed: 'Behoben' },
};
const SUMMARY_PLACEHOLDER = { en: '<summary>', de: '<Zusammenfassung>' };
const SECTION_NAMES = ['New', 'Changed', 'Fixed'];
// Changelog headings (English and German history) that feed the public sections.
const SECTION_ALIASES = { New: 'New', Neu: 'New', Changed: 'Changed', Geändert: 'Changed', Verbessert: 'Changed', Fixed: 'Fixed', Behoben: 'Fixed' };
// The only heading that is skipped silently; every other heading (e.g. "Technik und Betrieb") collapses into the generic line.
const SKIPPED_HEADINGS = ['Design records'];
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
  const internal = []; // bullets under other headings: never listed, they collapse
  const intro = [];
  let current = null; // null = intro, false = ignored section, else name
  for (const line of lines.slice(start + 1, end)) {
    const h = line.match(/^### (.+?)\s*$/);
    if (h) { current = SKIPPED_HEADINGS.includes(h[1]) ? false : (SECTION_ALIASES[h[1]] ?? 'other'); continue; }
    if (current === null) { if (line.trim()) intro.push(line.trim()); continue; }
    if (current === false) continue;
    const list = current === 'other' ? internal : sections[current];
    const b = line.match(/^- (.*)$/);
    if (b) list.push(b[1].trim());
    else if (/^\s+\S/.test(line) && list.length) list[list.length - 1] += ` ${line.trim()}`;
  }
  return { version, date, intro: intro.join(' '), sections, internal };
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

function trimExtract(intro, lang, max = 140) {
  // Drop intro sentences that mention internal work; fall back to the generic line when nothing is left.
  const sentences = intro.split(/(?<=[.!?])\s+/).filter((x) => x && !INTERNAL_RE.test(x));
  const s = sentences[0] ?? GENERIC[lang];
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : cut.length).replace(/[,;:\s]+$/, '')}…`;
}

export function draftEntry(parsed) {
  const { version, date, intro, sections, internal } = parsed;
  const headline = (lang) => `Version ${version}: ${SUMMARY_PLACEHOLDER[lang]}`;
  const body = (lang) => {
    // collapseInternal filters and shortens each section. The generic line is the last Fixed bullet, and only when the release has such work.
    const collapsed = SECTION_NAMES.map((n) => [n, collapseInternal(sections[n], lang)]);
    const kept = Object.fromEntries(collapsed.map(([n, items]) => [n, items.filter((i) => i !== GENERIC[lang])]));
    if (internal.length || collapsed.some(([, items]) => items.includes(GENERIC[lang]))) kept.Fixed.push(GENERIC[lang]);
    return SECTION_NAMES.filter((n) => kept[n].length)
      .map((n) => `## ${HEADINGS[lang][n]}\n\n${kept[n].map((i) => `- ${i}`).join('\n')}`).join('\n\n');
  };
  const text = (lang) => ({ headline: headline(lang), extract: trimExtract(intro, lang), body: body(lang) });
  return { id: `v${version.replace(/\./g, '-')}`, date, en: text('en'), de: text('de') };
}

const q = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, '\\n')}'`;

/**
 * A post as the game stores it (#2089): one index line for `src/data/news.ts` and one text file per language under
 * `src/data/news/`, so the game fetches only the text of the post and language it shows.
 */
export function renderEntryFiles(entry) {
  const file = (t) => `${JSON.stringify({ headline: t.headline, extract: t.extract, body: t.body.split('\n') }, null, 2)}\n`;
  return {
    index: `  { id: ${q(entry.id)}, date: ${q(entry.date)}, langs: ['de', 'en'] },   // TODO: translate news/${entry.id}.de.json`,
    files: { [`${entry.id}.de.json`]: file(entry.de), [`${entry.id}.en.json`]: file(entry.en) },
  };
}
