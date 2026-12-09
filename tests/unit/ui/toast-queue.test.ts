import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createToastQueue, TOAST_DURATION_MS, takeNext, type ToastMsg } from '../../../src/ui/components/toast';

const t = (title: string, show?: () => boolean): ToastMsg => ({ gain: 'achievement:star', title, sub: '', show });

describe('takeNext', () => {
  it('drops entries that should no longer be visible when shown', () => {
    let on = true;
    const q: ToastMsg[] = [t('a', () => on), 'plain', t('b', () => on), t('c')];
    on = false;   // the mode turns on while the toasts wait
    expect(takeNext(q)).toBe('plain');
    expect(takeNext(q)).toMatchObject({ title: 'c' });
    expect(takeNext(q)).toBeUndefined();
  });
});


describe('three-slot notification queue', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  function setup() {
    const visible = new Map<number, ToastMsg>(), shown: ToastMsg[] = [];
    const queue = createToastQueue((id, msg) => { visible.set(id, msg); shown.push(msg); }, id => visible.delete(id));
    return { queue, visible, shown };
  }
  it('shows three immediately, queues the rest FIFO, and gives each its full lifetime', () => {
    const { queue, visible, shown } = setup();
    for (const msg of ['a', 'b', 'c', 'd', 'e']) queue.push(msg);
    expect([...visible.values()]).toEqual(['a', 'b', 'c']);
    vi.advanceTimersByTime(TOAST_DURATION_MS - 1);
    expect([...visible.values()]).toEqual(['a', 'b', 'c']);
    vi.advanceTimersByTime(1);
    expect([...visible.values()]).toEqual(['d', 'e']);
    vi.advanceTimersByTime(TOAST_DURATION_MS);
    expect(visible.size).toBe(0); expect(shown).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
  it('dismissal frees exactly one slot and stale timers cannot close its replacement', () => {
    const { queue, visible } = setup();
    for (const msg of ['a', 'b', 'c', 'd']) queue.push(msg);
    const first = [...visible.keys()][0];
    vi.advanceTimersByTime(1000); queue.dismiss(first); queue.dismiss(first);
    expect([...visible.values()]).toEqual(['b', 'c', 'd']);
    vi.advanceTimersByTime(TOAST_DURATION_MS - 1000);
    expect([...visible.values()]).toEqual(['d']);
    vi.advanceTimersByTime(1000); expect(visible.size).toBe(0);
  });
  it('shows one toast at a time while a result board holds the limit to one (#2162), three again after', () => {
    const { queue, visible } = setup();
    queue.setLimit(1);
    for (const msg of ['a', 'b', 'c']) queue.push(msg);
    expect([...visible.values()]).toEqual(['a']);
    vi.advanceTimersByTime(TOAST_DURATION_MS); expect([...visible.values()]).toEqual(['b']);
    queue.setLimit(3); expect([...visible.values()]).toEqual(['b', 'c']);
  });
  it('does not consume messages or their reading time while the court is active', () => {
    const { queue, visible } = setup();
    queue.setPaused(true); queue.push('deferred');
    vi.advanceTimersByTime(TOAST_DURATION_MS * 2); expect(visible.size).toBe(0);
    queue.setPaused(false); expect([...visible.values()]).toEqual(['deferred']);
    vi.advanceTimersByTime(1000); queue.setPaused(true);
    vi.advanceTimersByTime(TOAST_DURATION_MS * 2); expect(visible.size).toBe(1);
    queue.setPaused(false); vi.advanceTimersByTime(TOAST_DURATION_MS - 1);
    expect(visible.size).toBe(1);
    vi.advanceTimersByTime(1); expect(visible.size).toBe(0);
  });
  it('checks suppression when a slot opens and removes now-suppressed active messages', () => {
    const { queue, visible } = setup(); let show = true;
    queue.push(t('active', () => show)); queue.push('plain'); queue.push('other');
    queue.push(t('queued', () => show)); queue.push('last');
    show = false; queue.refresh();
    expect([...visible.values()]).toEqual(['plain', 'other', 'last']);
  });
  it('treats an empty string as a message rather than the end of the queue', () => {
    const { queue, visible } = setup(); queue.push(''); expect([...visible.values()]).toEqual(['']);
  });
  it('keeps visible messages and only the six newest waiting messages on overflow', () => {
    const { queue, visible, shown } = setup();
    for (let n = 0; n < 30; n++) queue.push(String(n));
    expect([...visible.values()]).toEqual(['0', '1', '2']);
    vi.advanceTimersByTime(TOAST_DURATION_MS * 3);
    expect(shown).toEqual(['0', '1', '2', '24', '25', '26', '27', '28', '29']);
    expect(visible.size).toBe(0);
  });
  it('bounds waiting messages while play holds the queue', () => {
    const { queue, visible, shown } = setup();
    queue.setPaused(true);
    for (let n = 0; n < 30; n++) queue.push(String(n));
    expect(visible.size).toBe(0);
    queue.setPaused(false);
    vi.advanceTimersByTime(TOAST_DURATION_MS * 2);
    expect(shown).toEqual(['24', '25', '26', '27', '28', '29']);
    expect(visible.size).toBe(0);
  });
  it('a close handle hides its shown toast, frees the slot and drops a waiting one (#2160)', () => {
    const { queue, visible } = setup();
    const closeA = queue.push('a'); queue.push('b'); queue.push('c');
    const closeD = queue.push('d'); queue.push('e');
    closeD(); closeA();
    expect([...visible.values()]).toEqual(['b', 'c', 'e']);
    closeA();   // a repeat is a no-op
    expect([...visible.values()]).toEqual(['b', 'c', 'e']);
  });
});

