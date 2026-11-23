import { expect, it } from 'vitest';
import type { QuestInstance } from '../../../src/config/quests';
import { questLineRow } from '../../../src/ui/components/quests';

const quest: QuestInstance = { id: 'q1', typeId: 'D02', slot: 'A', target: 10, progress: 10, gold: 5, distinct: [], params: {} };

it('shows a saving mark for complete quests with a pending receipt', () => {
  const row = questLineRow({ ...quest, receipt: 'receipt:q1' }, ['receipt:q1']);
  expect(row).toContain('data-quest-status="complete-pending"');
  expect(row).toContain('class="quest-saving"');
  expect(row).not.toContain('class="quest-check"');
});

// #1408: a complete goal without a receipt waits for its claim; the row shows the claim button instead of the gold badge.
it('shows the claim button for a complete goal without a receipt', () => {
  const row = questLineRow(quest, []);
  expect(row).toContain('data-quest-status="claimable"');
  expect(row).toMatch(/<button type="button" class="ach-claim quest-claim" data-quest-claim="q1" aria-label="[^"]+">/);
  expect(row).not.toContain('class="quest-gold"');
  expect(row).not.toContain('class="quest-saving"');
});

it('replaces saving with the credited check when the pending receipt clears', () => {
  const row = questLineRow({ ...quest, receipt: 'receipt:q1' }, []);
  expect(row).toContain('data-quest-status="credited"');
  expect(row).toContain('class="quest-check"');
  expect(row).not.toContain('class="quest-saving"');
});
