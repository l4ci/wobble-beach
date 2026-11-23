/**
 * Markdown subset for the imprint and privacy pages (#1378): `#`/`##`/`###` headings, paragraphs whose single line
 * breaks stay line breaks (address blocks), `- ` lists, **bold** and `[text](target)` links to https, mailto, tel or a
 * site path. The source is HTML-escaped first and only this module's tags are emitted; any other link target keeps
 * its text only. Open points of the draft (`[PRÜFEN: …]`, `[Datum]`) render as a visible <mark>.
 * No imports: scripts/gen-legal.mjs runs this file directly in Node.
 */

/** One open point of the legal draft. tests/unit/ui/legal/open-points.test.ts blocks the merge while any is left. */
export const OPEN_POINT = /\[(?:PRÜFEN:[^\]]*|Datum)\]/g;

const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function inline(src: string): string {
  const links: string[] = [];
  // Links become placeholders first, so bold markers inside an address never turn into markup.
  const text = escapeHtml(src).replace(/\[([^\]]+)\]\(((?:https:\/\/|mailto:|tel:|\/)[^\s)]*)\)/g, (_m, label: string, href: string) => {
    links.push(`<a href="${href}"${href.startsWith('https:') ? ' rel="noopener noreferrer"' : ''}>${label}</a>`);
    return `\u0000${links.length - 1}\u0000`;
  }).replace(/\[([^\]]+)\]\([^)]*\)\)?/g, '$1');
  return text
    .replace(OPEN_POINT, point => `<mark class="legal-open">${point}</mark>`)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\u0000(\d+)\u0000/g, (_m, i: string) => links[Number(i)]);
}

export function renderLegal(source: string): string {
  const out: string[] = [];
  let para: string[] = [], list: string[] = [];
  const flush = (): void => {
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    if (list.length) out.push(`<ul>${list.map(i => `<li>${inline(i)}</li>`).join('')}</ul>`);
    para = []; list = [];
  };
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    const heading = /^(#{1,3})\s+(.*)$/.exec(line), item = /^-\s+(.*)$/.exec(line);
    if (!line) flush();
    else if (heading) { flush(); out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`); }
    else if (item) { if (para.length) flush(); list.push(item[1]); }
    else { if (list.length) flush(); para.push(line); }
  }
  flush();
  return out.join('');
}

/** Every open point left in `source`, in order. */
export function openPoints(source: string): string[] {
  return source.match(OPEN_POINT) ?? [];
}
