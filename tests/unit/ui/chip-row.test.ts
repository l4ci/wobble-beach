import { expect, it, vi } from 'vitest';
import { bindChipRow, chipKeyTarget, chipRowHtml } from '../../../src/ui/components/chip-row';

it('arrow keys step through the chips and wrap, Home and End jump, other keys do nothing', () => {
  expect(chipKeyTarget(4, 1, 'ArrowRight')).toBe(2);
  expect(chipKeyTarget(4, 3, 'ArrowRight')).toBe(0);
  expect(chipKeyTarget(4, 0, 'ArrowLeft')).toBe(3);
  expect(chipKeyTarget(4, 2, 'Home')).toBe(0);
  expect(chipKeyTarget(4, 1, 'End')).toBe(3);
  expect(chipKeyTarget(4, 1, 'a')).toBe(-1);
  expect(chipKeyTarget(0, 0, 'ArrowRight')).toBe(-1);
});
// #2934: in a column up and down move, and nothing wraps: up from the first button goes on to the controls above.
it('a column takes the up and down keys and leaves left and right to the menu', () => {
  expect(chipKeyTarget(4, 1, 'ArrowDown', true)).toBe(2);
  expect(chipKeyTarget(4, 1, 'ArrowUp', true)).toBe(0);
  expect(chipKeyTarget(4, 3, 'ArrowDown', true)).toBe(-1);
  expect(chipKeyTarget(4, 0, 'ArrowUp', true)).toBe(-1);
  expect(chipKeyTarget(4, 1, 'ArrowRight', true)).toBe(-1);
  expect(chipKeyTarget(4, 1, 'ArrowLeft', true)).toBe(-1);
  expect(chipKeyTarget(4, 2, 'Home', true)).toBe(0);
  expect(chipKeyTarget(4, 1, 'End', true)).toBe(3);
  expect(chipKeyTarget(4, 1, 'ArrowDown')).toBe(-1);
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
it('a picture replaces the icon and keeps the name', () => {
  const html = chipRowHtml([{ id: 'a', label: 'Alpha', icon: 'achievement:star', art: '<img src="x">' }], 'a');
  expect(html).toContain('<span class="ci" aria-hidden="true"><img src="x"></span>Alpha');
  expect(html).not.toContain('<svg');
});
// #2934: the menu keyboard also moves the focus on an arrow key. The row takes the key for itself, so one press is one step.
it('an arrow key the row uses goes no further; any other key does', () => {
  const chip = { dataset: { chip: 'a' }, closest: () => chip, focus() {} } as unknown as HTMLElement;
  const handlers: Record<string, (e: unknown) => void> = {};
  const row = { setAttribute() {}, getAttribute: () => null, addEventListener: (type: string, run: (e: unknown) => void) => { handlers[type] = run; },
    querySelectorAll: () => [chip, { dataset: { chip: 'b' } }], querySelector: () => null } as unknown as HTMLElement;
  vi.stubGlobal('CSS', { escape: (id: string) => id });
  const picked: string[] = [];
  bindChipRow(row, id => picked.push(id));
  const press = (key: string) => { let stopped = false; handlers.keydown!({ key, target: chip, preventDefault() {}, stopPropagation() { stopped = true; } }); return stopped; };
  expect(press('ArrowRight')).toBe(true);
  expect(press('ArrowDown')).toBe(false);
  expect(picked).toEqual(['b']);
  vi.unstubAllGlobals();
});
