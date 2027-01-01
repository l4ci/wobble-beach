import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const SHEET = '../../../src/styles/late.css?inline', COLLECTION = '../../../src/styles/late-collection.css?inline';
const added: { textContent: string }[] = [];
beforeEach(() => {
  vi.resetModules(); added.length = 0;
  vi.stubGlobal('document', { createElement: () => ({ textContent: '' }), head: { append: (el: { textContent: string }) => { added.push(el); } } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.doUnmock(SHEET); vi.doUnmock(COLLECTION); });

it('adds the styles once, however many screens ask', async () => {
  vi.doMock(SHEET, () => ({ default: '.lb-row{display:grid}' }));
  vi.doMock(COLLECTION, () => ({ default: '.achr{display:grid}' }));
  const { loadLateStyles } = await import('../../../src/app/late-styles');
  await Promise.all([loadLateStyles(), loadLateStyles()]);
  await loadLateStyles();
  expect(added.map(el => el.textContent)).toEqual(['.achr{display:grid}\n.lb-row{display:grid}']);
});

it('reports a failed fetch and gets the styles with the next try', async () => {
  vi.doMock(SHEET, () => { throw new Error('offline'); });
  const { loadLateStyles } = await import('../../../src/app/late-styles');
  await expect(loadLateStyles()).rejects.toThrow();
  expect(added).toEqual([]);
  vi.doMock(SHEET, () => ({ default: '.lb-row{display:grid}' }));
  await loadLateStyles();
  expect(added).toHaveLength(1);
});

it('waits for both sheets: Goals and the wardrobe are never shown with half their styles', async () => {
  vi.doMock(SHEET, () => ({ default: '.lb-row{display:grid}' }));
  vi.doMock(COLLECTION, () => { throw new Error('offline'); });
  const { loadLateStyles } = await import('../../../src/app/late-styles');
  await expect(loadLateStyles()).rejects.toThrow();
  expect(added).toEqual([]);
});
