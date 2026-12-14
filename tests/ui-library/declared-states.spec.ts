import { expect, test } from '@playwright/test';
import { loadCaseCatalog } from '../../tools/ui-library/case-declarations';
import { PER_STATE_CASES, UNWALKED_CASES } from './declared-states-contract';
import { openCase } from './open-case';
import { openVerifiedFrame } from './verified-frame';

const { caseDecls } = await loadCaseCatalog();

// One test per case (#1324): opening a case is almost all of the cost, so one test over every case would grow toward its timeout with the catalog.
test.describe('every declared case renders and every declared state is verified from the frame DOM', () => {
  test.describe.configure({ mode: 'parallel' });
  for (const { id, states } of caseDecls.filter(c => !Object.hasOwn(UNWALKED_CASES, c.id))) {
    test(id, async ({ page }) => {
      expect(states.length, `${id} declares states`).toBeGreaterThan(0);
      if (PER_STATE_CASES.includes(id)) {
        for (const state of states) await openVerifiedFrame(page, id, state);
        return;
      }
      await openCase(page, id);
      for (const state of states) {
        await expect(page.locator(`#expectations li[data-state="${state}"]`), `${id}/${state}`).toHaveAttribute('data-status', 'pass');
      }
      await expect(page.locator('#diagnostics')).toHaveText('');
    });
  }
});
