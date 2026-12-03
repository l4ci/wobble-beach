import { describe, expect, it } from 'vitest';
import { createLinkTracker, LINK_WAIT_NOTICE_MS, linkQuality, type LinkView } from '../../../src/ui/components/link-status';

const view = (patch: Partial<LinkView> = {}): LinkView => ({ active: true, rttMs: 60, jitterMs: 5, waiting: false, waitMs: 0, waitPhases: 0, ...patch });

describe('linkQuality', () => {
  it('maps round-trip time and jitter to three steps', () => {
    expect(linkQuality(40, 5)).toBe('good');
    expect(linkQuality(60, null)).toBe('good');   // one sample: no jitter yet
    expect(linkQuality(150, 10)).toBe('fair');
    expect(linkQuality(80, 35)).toBe('fair');
    expect(linkQuality(300, 5)).toBe('poor');
    expect(linkQuality(80, 90)).toBe('poor');
  });
  it('has no step before the first measurement', () => {
    expect(linkQuality(null, null)).toBeNull();
  });
});

describe('createLinkTracker', () => {
  it('shows the quality and no notice while play runs', () => {
    expect(createLinkTracker()(view())).toEqual({ quality: 'good', stalled: false });
  });
  it('says nothing outside an online match', () => {
    expect(createLinkTracker()(view({ active: false, waiting: true, waitMs: 900, waitPhases: 1 }))).toEqual({ quality: null, stalled: false });
  });
  it('raises the notice only after the current wait passes the threshold, and drops it when play continues', () => {
    const track = createLinkTracker();
    track(view({ waitMs: 1000, waitPhases: 3 }));   // earlier, already settled waits
    expect(track(view({ waiting: true, waitMs: 1000 + LINK_WAIT_NOTICE_MS - 50, waitPhases: 4 })).stalled).toBe(false);
    expect(track(view({ waiting: true, waitMs: 1000 + LINK_WAIT_NOTICE_MS + 10, waitPhases: 4 })).stalled).toBe(true);
    expect(track(view({ waiting: false, waitMs: 1000 + LINK_WAIT_NOTICE_MS + 20, waitPhases: 4 })).stalled).toBe(false);
  });
  it('starts a new wait from zero when one wait ends and the next begins between two reads', () => {
    const track = createLinkTracker();
    track(view({ waiting: true, waitMs: 150, waitPhases: 1 }));
    expect(track(view({ waiting: true, waitMs: 260, waitPhases: 2 })).stalled).toBe(false);
  });
  it('treats a wait already under way at the first read as just started', () => {
    const track = createLinkTracker();
    expect(track(view({ waiting: true, waitMs: 5000, waitPhases: 9 })).stalled).toBe(false);
    expect(track(view({ waiting: true, waitMs: 5000 + LINK_WAIT_NOTICE_MS + 1, waitPhases: 9 })).stalled).toBe(true);
  });
});
