import type { Page } from '@playwright/test';
import { describe, expect, it } from 'vitest';
import { settlePeerDelivery } from '../../engines/controlled-peers';

interface Wire { sent: number; received: number; open: boolean }
/** A page that reports the given counters; the last entry repeats. */
const pageWith = (...reads: Wire[]): Page => {
  let i = 0;
  return { evaluate: () => Promise.resolve(reads[Math.min(i++, reads.length - 1)]) } as unknown as Page;
};

describe('settlePeerDelivery (#2749)', () => {
  it('fails at its own limit and names the counters of both pages', async () => {
    const pages = [pageWith({ sent: 7, received: 4, open: true }), pageWith({ sent: 4, received: 5, open: true })];
    const started = performance.now();
    const error = await settlePeerDelivery(pages, 100).then(() => null, (e: Error) => e);
    expect(error?.message).toContain('page 0: sent 7, received 4, open true');
    expect(error?.message).toContain('page 1: sent 4, received 5, open true');
    expect(error?.message).toContain('100 ms');
    expect(performance.now() - started).toBeLessThan(4000);
  }, 20_000);

  it('waits for a late packet', async () => {
    const sender = pageWith({ sent: 7, received: 4, open: true });
    const late = pageWith({ sent: 4, received: 5, open: true }, { sent: 4, received: 7, open: true });
    await expect(settlePeerDelivery([sender, late])).resolves.toBeUndefined();
  });

  it('waits for nothing while a page has no open link', async () => {
    const pages = [pageWith({ sent: 7, received: 4, open: true }), pageWith({ sent: 0, received: 0, open: false })];
    await expect(settlePeerDelivery(pages)).resolves.toBeUndefined();
  });
});
