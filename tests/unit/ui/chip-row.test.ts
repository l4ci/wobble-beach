import { expect, it } from 'vitest';
import { chipKeyTarget, chipRowHtml } from '../../../src/ui/components/chip-row';

it('arrow keys step through the chips and wrap, Home and End jump, other keys do nothing', () => {
  expect(chipKeyTarget(4, 1, 'ArrowRight')).toBe(2);
  expect(chipKeyTarget(4, 3, 'ArrowRight')).toBe(0);
  expect(chipKeyTarget(4, 0, 'ArrowLeft')).toBe(3);
  expect(chipKeyTarget(4, 2, 'Home')).toBe(0);
  expect(chipKeyTarget(4, 1, 'End')).toBe(3);
  expect(chipKeyTarget(4, 1, 'a')).toBe(-1);
  expect(chipKeyTarget(0, 0, 'ArrowRight')).toBe(-1);
});
it('renders one tab button per chip: icon, label, only the active one in the Tab cycle', () => {
  const html = chipRowHtml([{ id: 'a', label: 'Alpha', icon: 'achievement:star' }, { id: 'b<', label: 'Beta', icon: 'cosmetic:palette' }], 'b<', 'panel');
  expect(html.match(/role="tab"/g)).toHaveLength(2);
  expect(html).toContain('data-chip="a"');
  expect(html).toContain('data-chip="b&lt;"');
  expect(html).toMatch(/class="chip"[^>]*data-chip="a"[^>]*aria-selected="false"[^>]*tabindex="-1"/);
  expect(html).toMatch(/class="chip on"[^>]*data-chip="b&lt;"[^>]*aria-selected="true"[^>]*tabindex="0"/);
  expect(html).toContain('aria-controls="panel"');
  expect(html).toContain('id="panel-chip-a"');
  expect(chipRowHtml([{ id: 'a', label: 'A', icon: '' }], 'a', undefined, 'x')).toContain('id="x-chip-a"');
  expect(html).toContain('Alpha');
  expect(html.match(/<svg /g)).toHaveLength(2);
  expect(html).not.toMatch(/role="img"|aria-label=/);
  expect(html).not.toContain('cosmetic:palette');
});
