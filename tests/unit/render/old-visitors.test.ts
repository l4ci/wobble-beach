import { beforeEach, expect, it, vi } from 'vitest';
import type { Gimmick } from '../../../src/fx/gimmicks';

const sand = vi.fn();
beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); vi.doUnmock('../../../src/render/gimmicks'); });
const ctx = {} as CanvasRenderingContext2D, gimmicks: Gimmick[] = [];

it('leaves the old beach without visitors until their drawings are there', async () => {
  vi.doMock('../../../src/render/gimmicks', () => ({ drawSandGimmicks: sand }));
  const { drawSandGimmicks, loadOldVisitors } = await import('../../../src/render/old-visitors');
  drawSandGimmicks(ctx, gimmicks, { frame: 1 });
  expect(sand).not.toHaveBeenCalled();
  await loadOldVisitors();
  drawSandGimmicks(ctx, gimmicks, { frame: 1 });
  expect(sand).toHaveBeenCalledWith(ctx, gimmicks, { frame: 1 });
});

it('fetches them again after a failed try', async () => {
  vi.doMock('../../../src/render/gimmicks', () => { throw new Error('offline'); });
  const { drawSandGimmicks, loadOldVisitors } = await import('../../../src/render/old-visitors');
  await expect(loadOldVisitors()).rejects.toThrow();
  vi.doMock('../../../src/render/gimmicks', () => ({ drawSandGimmicks: sand }));
  await loadOldVisitors();
  drawSandGimmicks(ctx, gimmicks, { frame: 1 });
  expect(sand).toHaveBeenCalledOnce();
});
