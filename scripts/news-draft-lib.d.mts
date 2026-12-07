export interface ParsedSection {
  version: string;
  date: string;
  intro: string;
  sections: { New: string[]; Changed: string[]; Fixed: string[] };
  internal: string[];
}
export interface DraftText { headline: string; extract: string; body: string }
export interface DraftEntry { id: string; date: string; en: DraftText; de: DraftText }
export const INTERNAL_KEYWORDS: string[];
export function parseNewestSection(text: string): ParsedSection;
export function collapseInternal(bullets: string[], lang?: 'en' | 'de'): string[];
export function draftEntry(parsed: ParsedSection): DraftEntry;
export function renderEntryFiles(entry: DraftEntry): { index: string; files: Record<string, string> };
