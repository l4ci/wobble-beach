import type { CoverageInput, CoverageReport, Gap, LibraryCase, Obligation } from './types';

const BLANKET = /^(default|covered|n\/?a|todo|tbd|none)\b|covered elsewhere|default[- ]covered/i;
const MIN_REASON = 20;
const strongReason = (reason: string): boolean => reason.trim().length >= MIN_REASON && !BLANKET.test(reason.trim());

/** Reconciles candidates, obligations, declared cases and run evidence. Counts are per obligation, never per file. */
export function evaluateCoverage(input: CoverageInput): CoverageReport {
  const gaps: Gap[] = [];
  const candidates = new Set(input.candidates.map(c => c.key));
  const cases = new Map(input.cases.map(c => [c.id, c]));
  const mapped = new Set<string>();
  const counts = { discovered: input.candidates.length, declared: 0, rendered: 0, verified: 0 };
  const gap = (kind: Gap['kind'], key: string, detail: string) => gaps.push({ kind, key, detail });
  for (const ob of input.obligations as readonly Obligation[]) {
    mapped.add(ob.key);
    if (!candidates.has(ob.key)) { gap('stale-obligation', ob.key, 'Source no longer produces this candidate; remove or update the mapping.'); continue; }
    if (ob.exclusion) { if (!strongReason(ob.exclusion.reason)) gap('weak-exclusion', ob.key, `Exclusion needs a specific nonvisual reason, got: "${ob.exclusion.reason}"`); continue; }
    if (ob.alias) {
      if (!candidates.has(ob.alias.of) || !strongReason(ob.alias.reason)) gap('bad-alias', ob.key, `Alias must name a discovered candidate (${ob.alias.of}) with a specific reason.`);
      continue;
    }
    if (!ob.cases.length) { gap('no-case', ob.key, 'No executable case is listed.'); continue; }
    const unknown = ob.cases.filter(id => !cases.has(id));
    if (unknown.length) { gap('unknown-case', ob.key, `Unknown case: ${unknown.join(', ')}`); continue; }
    const available = new Set(ob.cases.flatMap(id => cases.get(id)!.states));
    const absent = ob.states.filter(s => !available.has(s));
    if (absent.length) { gap('missing-state', ob.key, `No listed case declares state: ${absent.join(', ')}`); continue; }
    counts.declared++;
    if (!input.rendered) continue;
    if (!ob.cases.every(id => input.rendered!.has(id))) { gap('unrendered', ob.key, `Case did not render: ${ob.cases.filter(id => !input.rendered!.has(id)).join(', ')}`); continue; }
    counts.rendered++;
    if (!input.verified) continue;
    if (!ob.cases.every(id => input.verified!.has(id))) { gap('unverified', ob.key, `Rendered but expectations not verified: ${ob.cases.filter(id => !input.verified!.has(id)).join(', ')}`); continue; }
    counts.verified++;
  }
  for (const c of input.candidates) if (!mapped.has(c.key)) gap('unmapped-candidate', c.key, `${c.kind} ${c.label} has no family occurrence mapping.`);
  return { gaps, counts };
}

/** The classification ledger, one `<id> <class>` line per case; `#` lines are comments. */
export const LEDGER_PATH = 'tests/ui-library/catalog-classification.txt';

/** The only Screens cases shown alone on white: the logo, two overlays drawn over the court (#2164) and the static legal page. */
export const SCREEN_ATOMS: readonly string[] = ['legal-page', 'menu-brand', 'rotate-hint', 'tilt-hud'];

/** The presentation rule: Foundations, Controls, Feedback and Assets cases are atoms; screens are compositions but for SCREEN_ATOMS. */
export function presentationGaps(cases: readonly Pick<LibraryCase, 'id' | 'group' | 'presentation'>[]): Gap[] {
  const gap = (key: string, detail: string): Gap => ({ kind: 'presentation', key, detail });
  return cases.flatMap(({ id, group, presentation }) => {
    const atom = presentation === 'atom';
    if (['Foundations', 'Controls', 'Feedback', 'Assets'].includes(group) && !atom) return [gap(id, `is in ${group}: set presentation: 'atom'`)];
    if (group === 'Screens' && atom !== SCREEN_ATOMS.includes(id)) {
      return [gap(id, atom ? 'is a screen: remove presentation: \'atom\', or add it to SCREEN_ATOMS with a reason' : 'is in SCREEN_ATOMS but is not an atom')];
    }
    return [];
  });
}

/** A case's ledger class, a function of `presentation` and `atomLayout` (docs/ui-library.md). */
export function catalogClass(item: Pick<LibraryCase, 'presentation' | 'atomLayout'>): string {
  return item.presentation !== 'atom' ? 'composition' : item.atomLayout === 'single-sheet' ? 'single-sheet-atom' : 'per-state-atom';
}

/** Disagreements between the manifest cases and the ledger text, one gap per case id; empty = in sync. */
export function ledgerGaps(cases: readonly Pick<LibraryCase, 'id' | 'presentation' | 'atomLayout'>[], ledger: string): Gap[] {
  const listed = new Map<string, string[]>();
  for (const line of ledger.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))) {
    const [id, cls = ''] = line.split(/\s+/);
    listed.set(id, [...(listed.get(id) ?? []), cls]);
  }
  const gaps: Gap[] = [];
  const gap = (key: string, detail: string) => gaps.push({ kind: 'ledger', key, detail });
  const ids = new Set(cases.map(c => c.id));
  for (const item of cases) {
    const want = catalogClass(item), have = listed.get(item.id);
    if (!have) gap(item.id, `has no line in ${LEDGER_PATH}: add "${item.id} ${want}"`);
    else if (have.length > 1) gap(item.id, `has ${have.length} lines in ${LEDGER_PATH}: keep one`);
    else if (have[0] !== want) gap(item.id, `is "${want}", ${LEDGER_PATH} says "${have[0]}": change the line`);
  }
  for (const id of listed.keys()) if (!ids.has(id)) gap(id, `is no catalog case: remove its line from ${LEDGER_PATH}`);
  return gaps;
}
