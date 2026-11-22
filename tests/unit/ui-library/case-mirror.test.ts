import { describe, expect, it, vi } from 'vitest';

// The manifest's case modules are browser code. Loading them needs only two stand-ins: the
// Vite-only scaffold module (read inside mount, never at load) and one `matchMedia` call that
// screens.ts makes while declaring an expectation. Neither changes a case id or state.
vi.hoisted(() => { (globalThis as { matchMedia?: unknown }).matchMedia = () => ({ matches: false }); });
vi.mock('virtual:ui-library-scaffold', () => ({ default: '' }));

import { cases } from '../../../tools/ui-library/manifest';
import { caseDecls } from '../../../tools/ui-library/obligations';
import { caseDeclDrift } from '../../../tools/ui-library/reconcile';

// pnpm check:ui-library evaluates coverage against the Node mirror; this keeps the mirror honest
// without a browser, so the small gate tier (pnpm check) catches a case id or state change.
describe('ui-library case mirror', () => {
  it('declares the same case ids and states as the browser manifest', () => {
    expect(caseDeclDrift(caseDecls, cases.map(c => ({ id: c.id, states: c.states })))).toEqual([]);
  });
});
