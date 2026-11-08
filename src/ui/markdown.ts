/**
 * Markdown subset for news articles (#509): headings, **bold**, *italic*, lists, `[text](https://…)` links.
 * Safe by construction: the source is HTML-escaped first and only this module's own tags are emitted, so no raw HTML
 * from the source survives; links are limited to http(s) and open in a new tab without an opener.
 */
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, c => ESC[c]);

function emphasis(s: string): string {
  return s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*(?!\s)([^*]+?)\*(?!\*)/g, '$1<em>$2</em>');
}

function inline(src: string): string {
  const links: string[] = [];
  // Links first, as placeholders: emphasis markers inside an address must never become markup.
  const text = escapeHtml(src).replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, url: string) => {
    links.push(`<a href="${url}" target="_blank" rel="noopener noreferrer">${emphasis(label)}</a>`);
    return `\u0000${links.length - 1}\u0000`;
  }).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');   // any other target (javascript:, data:, relative): keep the text only
  return emphasis(text).replace(/\u0000(\d+)\u0000/g, (_m, i: string) => links[Number(i)]);
}

export function renderMarkdown(source: string): string {
  const out: string[] = [];
  let list: { tag: 'ul' | 'ol'; items: string[] } | null = null, para: string[] = [];
  const flushPara = (): void => { if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`); para = []; };
  const flushList = (): void => { if (list) out.push(`<${list.tag}>${list.items.map(i => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`); list = null; };
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    const heading = /^(#{1,3})\s+(.*)$/.exec(line), item = /^(?:([-*])|(\d+)\.)\s+(.*)$/.exec(line);
    if (!line) { flushPara(); flushList(); }
    else if (heading) { flushPara(); flushList(); const level = heading[1].length < 3 ? 3 : 4; out.push(`<h${level}>${inline(heading[2])}</h${level}>`); }
    else if (item) {
      flushPara();
      const tag = item[1] ? 'ul' : 'ol';
      if (list && list.tag !== tag) flushList();
      (list ??= { tag, items: [] }).items.push(item[3]);
    } else { flushList(); para.push(line); }
  }
  flushPara(); flushList();
  return out.join('');
}
