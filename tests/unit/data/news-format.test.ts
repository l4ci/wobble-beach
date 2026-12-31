import { describe, expect, it } from 'vitest';
import type { NewsText } from '../../../src/data/news';
import { NEWS_POSTS as NEWS } from '../../news-posts';

/** The format rule for version posts (docs/release.md, .rota/RELEASE.md): headline, one-sentence extract, sections in fixed order, a generic line only as the last Fixed bullet. */
const SECTIONS = {
  en: { names: ['New', 'Improved', 'Fixed'], generic: 'Security, performance and server optimisations.' },
  de: { names: ['Neu', 'Verbessert', 'Behoben'], generic: 'Sicherheit, Performance und Server-Optimierungen.' },
} as const;

function formatProblems(version: string, lang: 'en' | 'de', text: NewsText): string[] {
  const out: string[] = [];
  const { names, generic } = SECTIONS[lang];
  if (!new RegExp(`^Version ${version.replace(/\./g, '\\.')}: \\S.*[^.\\s]$`).test(text.headline)) out.push(`headline "${text.headline}" is not "Version ${version}: <summary>" without a trailing dot`);
  if (/\d{4}-\d{2}-\d{2}/.test(text.headline)) out.push('headline carries a date');
  if (/[<>]/.test(text.headline)) out.push('headline keeps the draft placeholder');
  if (!/^[^.!?]+[.!?]$/.test(text.extract)) out.push('extract is not exactly one sentence');
  if (text.body.includes('\n\n\n')) out.push('body has a double blank line');
  const lines = text.body.split('\n');
  const heads = lines.filter(l => l.startsWith('#'));
  if (heads.some(h => !h.startsWith('## '))) out.push('body uses a heading level other than ##');
  const found = heads.map(h => h.slice(3));
  const order = found.map(h => names.indexOf(h as never));
  if (order.includes(-1)) out.push(`unknown section among ${found.join(', ')}`);
  else if (order.some((n, i) => i > 0 && n <= order[i - 1]!)) out.push(`sections ${found.join(', ')} are not in the order ${names.join(', ')}`);
  if (lines[0] !== `## ${found[0]}`) out.push('body does not start with a section heading');
  const fixedAt = lines.indexOf(`## ${names[2]}`);
  const fixed = fixedAt < 0 ? [] : lines.slice(fixedAt + 1).filter(l => l.trim());
  // The line stands only in a release with such work; no test can know that, only where it stands.
  if (lines.includes(`- ${generic}`) && fixed.at(-1) !== `- ${generic}`) out.push(`"${generic}" is not the last Fixed bullet`);
  for (const l of lines) if (l.trim() && !l.startsWith('## ') && !l.startsWith('- ')) out.push(`body line "${l}" is neither a heading nor a "- " bullet`);
  for (let i = 0; i < found.length; i++) {
    const start = lines.indexOf(`## ${found[i]}`), end = i + 1 < found.length ? lines.indexOf(`## ${found[i + 1]}`) : lines.length;
    if (!lines.slice(start + 1, end).some(l => l.startsWith('- '))) out.push(`section ${found[i]} is empty`);
  }
  return out;
}

describe('version posts follow the news format rule (#1055)', () => {
  const versionPosts = NEWS.filter(e => /^v\d+-\d+-\d+$/.test(e.id));
  it('finds the version posts', () => expect(versionPosts.length).toBeGreaterThanOrEqual(4));
  for (const e of versionPosts) {
    const version = e.id.slice(1).replace(/-/g, '.');
    for (const lang of ['de', 'en'] as const) {
      it(`${e.id} ${lang}`, () => expect(formatProblems(version, lang, e[lang])).toEqual([]));
    }
  }
  const post = (body: string): NewsText => ({ headline: 'Version 1.0.0: a hat', extract: 'One.', body });
  it('fails explicitly for a loose line', () => {
    expect(formatProblems('1.0.0', 'en', post('## New\n\n- a\n\nloose text')).some(x => x.includes('loose text'))).toBe(true);
  });
  it('needs no generic line, and accepts it only as the last Fixed bullet', () => {
    const line = `- ${SECTIONS.en.generic}`;
    expect(formatProblems('1.0.0', 'en', post('## New\n\n- a'))).toEqual([]);
    expect(formatProblems('1.0.0', 'en', post('## Fixed\n\n- a'))).toEqual([]);
    expect(formatProblems('1.0.0', 'en', post(`## Fixed\n\n- a\n${line}`))).toEqual([]);
    for (const body of [`## Fixed\n\n${line}\n- a`, `## New\n\n- a\n${line}`]) expect(formatProblems('1.0.0', 'en', post(body))).toHaveLength(1);
  });
  it('rejects the old draft layout', () => {
    const old: NewsText = { headline: 'Wobble Beach v0.14.0 — 2026-11-13', extract: 'One. Two.', body: '## Changed\n\n- x' };
    expect(formatProblems('0.14.0', 'en', old).length).toBeGreaterThanOrEqual(4);
  });
});
