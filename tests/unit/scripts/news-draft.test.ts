import { describe, expect, it } from 'vitest';
import {
  collapseInternal,
  draftEntry,
  parseNewestSection,
  renderEntryFiles,
} from '../../../scripts/news-draft-lib.mjs';

const SAMPLE = `# Changelog

## v0.10.0 — 2026-11-08

Profile and account merge into one overlay. Stats get their own screen. The API was hardened too.

### New

- **One player overlay.** Profile and account are two tabs under one header.
- **Hardened sessions.** Security fix: session cookies are now rotated on sign-in.
- **Signed-in e-mail.** \`GET /account\` returns the account e-mail via the API.

### Changed

- The pause headline is yellow, and the "Esc = Resume" hint is gone.
- Unhashed public files get \`Cache-Control\` on the edge Caddy. Reload the Caddy config on deploy.
- Server logs now include request ids.

### Fixed

- Escape dismisses the account nudge. Focus returns to the pill.

### Technik und Betrieb

- Postgres-Backup läuft jetzt nachts.

### Design records

- **Internal record.** Not for the public.

## v0.9.0 — 2026-10-30

Older release.

### New

- **Old thing.** Should never show.
`;

const EN_GENERIC = 'Security, performance and server optimisations.';
const DE_GENERIC = 'Sicherheit, Performance und Server-Optimierungen.';

describe('parseNewestSection', () => {
  it('reads only the newest section', () => {
    const p = parseNewestSection(SAMPLE);
    expect(p.version).toBe('0.10.0');
    expect(p.date).toBe('2026-11-08');
    expect(p.intro).toContain('Profile and account merge');
    expect(p.sections.New).toHaveLength(3);
    expect(p.sections.Changed).toHaveLength(3);
    expect(p.sections.Fixed).toHaveLength(1);
    expect(p.internal).toEqual(['Postgres-Backup läuft jetzt nachts.']);
    expect(JSON.stringify(p)).not.toContain('Old thing');
    expect(JSON.stringify(p)).not.toContain('Internal record');
  });
});

describe('collapseInternal', () => {
  it('replaces internal bullets with one generic line', () => {
    const p = parseNewestSection(SAMPLE);
    const all = [...p.sections.New, ...p.sections.Changed, ...p.sections.Fixed];
    const en = collapseInternal(all, 'en');
    expect(en.filter((b: string) => b === EN_GENERIC)).toHaveLength(1);
    expect(en[en.length - 1]).toBe(EN_GENERIC);
    const text = en.join('\n');
    expect(text).not.toMatch(/Hardened|Caddy|deploy|Signed-in e-mail|Server logs/i);
    expect(text).toContain('One player overlay');
    expect(text).toContain('The pause headline is yellow');
    expect(text).toContain('Escape dismisses the account nudge');
    expect(collapseInternal(all, 'de').at(-1)).toBe(DE_GENERIC);
  });

  it('adds no generic line when nothing matches', () => {
    const out = collapseInternal(['**Shiny hat.** A new hat.', 'Ball bounces higher.'], 'en');
    expect(out).toEqual(['Shiny hat', 'Ball bounces higher']);
  });
});

describe('draftEntry', () => {
  it('builds id, headline, extract and body', () => {
    const e = draftEntry(parseNewestSection(SAMPLE));
    expect(e.id).toBe('v0-10-0');
    expect(e.date).toBe('2026-11-08');
    expect(e.en.headline).toBe('Version 0.10.0: <summary>');
    expect(e.de.headline).toBe('Version 0.10.0: <Zusammenfassung>');
    expect(e.en.extract.length).toBeLessThanOrEqual(140);
    expect(e.en.extract.startsWith('Profile and account merge')).toBe(true);
    expect(e.en.body).toContain('## New');
    expect(e.en.body).toContain('## Improved');
    expect(e.en.body).toContain('## Fixed');
    expect(e.en.body).toContain('- One player overlay');
    expect(e.de.body).toContain('## Neu');
    expect(e.de.body).toContain('## Verbessert');
    expect(e.de.body).toContain('## Behoben');
    expect(e.de.body).toContain(DE_GENERIC);
    expect(e.en.body.split(EN_GENERIC)).toHaveLength(2);
    expect(e.de.body.split(DE_GENERIC)).toHaveLength(2);
    // security, server, deploy and operations bullets never appear item by item
    expect(`${e.en.body}\n${e.de.body}`).not.toMatch(/Hardened|session cookies|Caddy|deploy|Server logs|Signed-in e-mail|Postgres/i);
    expect(e.en.extract).toBe('Profile and account merge into one overlay.');
    expect(e.en.body).toContain('Escape dismisses the account nudge');
  });
});

describe('draftEntry edge cases', () => {
  it('collapses a changelog that only has internal bullets and an internal intro', () => {
    const e = draftEntry(parseNewestSection('## v1.0.0 — 2026-01-01\n\nServer deploy changes.\n\n### Betrieb und Kompatibilität\n\n- Token rotation on the server.\n'));
    expect(e.en.body).toBe(`## Fixed\n\n- ${EN_GENERIC}`);
    expect(e.en.extract).toBe(EN_GENERIC);
  });
  it('keeps German history headings in the public sections, and adds no generic line without internal work', () => {
    const e = draftEntry(parseNewestSection('## v1.0.0 — 2026-01-01\n\nHi.\n\n### Neu\n\n- Hut.\n\n### Verbessert\n\n- Ball.\n'));
    expect(e.en.body).toBe(`## New\n\n- Hut\n\n## Improved\n\n- Ball`);
  });
});

describe('renderEntryFiles', () => {
  it('writes one index line and one JSON text file per language, the body as lines (#2089)', () => {
    const e = draftEntry(parseNewestSection(SAMPLE));
    e.en.extract = "It's a \"test\"";
    const { index, files } = renderEntryFiles(e);
    expect(index).toBe("  { id: 'v0-10-0', date: '2026-11-08', langs: ['de', 'en'] },   // TODO: translate news/v0-10-0.de.json");
    expect(Object.keys(files)).toEqual(['v0-10-0.de.json', 'v0-10-0.en.json']);
    const en = JSON.parse(files['v0-10-0.en.json']);
    expect(en).toEqual({ headline: e.en.headline, extract: "It's a \"test\"", body: e.en.body.split('\n') });
    expect(JSON.parse(files['v0-10-0.de.json']).headline).toBe(e.de.headline);
    expect(Object.values(files).every(text => text.endsWith('}\n') && !text.includes('\r'))).toBe(true);
  });
});
