import { afterEach, describe, expect, it, vi } from 'vitest';
import * as toastModule from '../../../src/ui/components/toast';
import { createToastQueue, TOAST_DURATION_MS, type GainToast, type ToastMsg } from '../../../src/ui/components/toast';

function mergeToastMessages(messages: readonly ToastMsg[]): ToastMsg | undefined {
  const merge = Reflect.get(toastModule, 'mergeToastMessages') as ((messages: readonly ToastMsg[]) => ToastMsg | undefined) | undefined;
  expect(merge).toBeTypeOf('function');
  return merge?.(messages);
}

const gold = (amount: number, kind = 'gold'): GainToast => ({ gain: 'achievement:trophy', title: `Gold ${amount}`, sub: '', merge: { kind, amount, title: total => `Gold ${total}` } });
const quest = (sub: string, run?: () => void, show?: () => boolean): GainToast => ({ gain: 'quest:wins', title: 'Quest complete', sub, action: run && { label: 'Claim', run }, show, merge: { kind: 'quest-ready' } });

describe('pure toast merging (#2305)', () => {
  it('sums amounts without parsing translated copy or mutating inputs', () => {
    const first = gold(20), second = gold(50);
    expect(mergeToastMessages([first, second])).toMatchObject({ title: 'Gold 70', merge: { amount: 70 } });
    expect(first.title).toBe('Gold 20');
  });
  it('sums gold credits from different sources while retaining their original detail copy', () => {
    const achievement = { ...gold(20, 'gold-credit:p1'), sub: 'Wins' };
    const claimedQuest: GainToast = { gain: 'quest:points', title: '+5 gold', sub: 'Quest', merge: { kind: 'gold-credit:p1', amount: 5, title: total => `+${total} gold` } };
    expect(mergeToastMessages([achievement, claimedQuest])).toMatchObject({ title: 'Gold 25', sub: 'Wins · Quest', merge: { amount: 25 } });
    expect(claimedQuest.title).toBe('+5 gold');
  });
  it('counts same-kind events, preserves their details and invokes all eligible actions', () => {
    const a = vi.fn(), b = vi.fn(); let enabled = true;
    const merged = mergeToastMessages([quest('Wins', a), quest('Rallies', b, () => enabled)]) as GainToast;
    expect(merged.title).toBe('Quest complete ×2'); expect(merged.sub).toBe('Wins · Rallies');
    expect(merged.action?.label).toBe('Claim');
    enabled = false; merged.action?.run(); expect(a).toHaveBeenCalledOnce(); expect(b).not.toHaveBeenCalled();
  });
  it('runs each eligible action once per activation and offers none when no member has one (#2646)', () => {
    const a = vi.fn(), b = vi.fn();
    const merged = mergeToastMessages([quest('Wins', a), quest('Sets'), quest('Rallies', b)]) as GainToast;
    merged.action?.run(); expect(a).toHaveBeenCalledOnce(); expect(b).toHaveBeenCalledOnce();
    expect((mergeToastMessages([quest('Wins'), quest('Sets')]) as GainToast).action).toBeUndefined();
  });
  it('counts exact repeated text, leaving single messages untouched', () => {
    expect(mergeToastMessages(['Saved', 'Saved'])).toBe('Saved ×2');
    const first = gold(10); expect(mergeToastMessages([first])).toBe(first);
  });
});

describe('queued and visible toast merging (#2305)', () => {
  afterEach(() => vi.useRealTimers());
  function setup() {
    vi.useFakeTimers(); const visible = new Map<number, ToastMsg>();
    const queue = createToastQueue((id, msg) => visible.set(id, msg), id => visible.delete(id));
    return { queue, visible, messages: () => [...visible.values()] };
  }
  it('measures the four-second timer and bounded burst lifetime against the baseline', () => {
    vi.useFakeTimers(); vi.setSystemTime(0);
    const expired = new Map<number, number>();
    const queue = createToastQueue(() => {}, id => { expired.set(id, Date.now()); });
    const clears = vi.spyOn(globalThis, 'clearTimeout');
    queue.push(gold(10)); vi.advanceTimersByTime(1000); queue.push(gold(20));
    vi.advanceTimersByTime(1000); queue.push(gold(30));
    const mergeRestarts = clears.mock.calls.length; clears.mockRestore();
    vi.advanceTimersByTime(6000);
    const measured = { durationMs: TOAST_DURATION_MS, mergeRestarts, originalLifetimeMs: expired.get(1), burstLifetimeMs: Math.max(...expired.values()) };
    console.info('#2305 timer measurement', JSON.stringify(measured));
    expect(measured).toEqual({ durationMs: 4000, mergeRestarts: 1, originalLifetimeMs: 5000, burstLifetimeMs: 5000 });
  });
  it('expiry, dismiss and the close handle never run an action, also for a merged toast (#2646)', () => {
    const { queue, visible } = setup(); const a = vi.fn(), b = vi.fn(), c = vi.fn();
    queue.push(quest('Wins', a)); queue.push(quest('Rallies', b));
    vi.advanceTimersByTime(2 * TOAST_DURATION_MS); expect(visible.size).toBe(0);
    queue.push(quest('Wins', a)); queue.push(quest('Rallies', b)); const [id] = visible.keys();
    queue.dismiss(id!); expect(visible.size).toBe(0);
    const close = queue.push(quest('Sets', c)); close(); expect(visible.size).toBe(0);
    expect(a).not.toHaveBeenCalled(); expect(b).not.toHaveBeenCalled(); expect(c).not.toHaveBeenCalled();
  });
  it('updates a visible toast in its original slot and restarts its timer only once', () => {
    const { queue, visible, messages } = setup(); queue.push(gold(10)); const [id] = visible.keys();
    vi.advanceTimersByTime(3000); queue.push(gold(20));
    expect([...visible.keys()]).toEqual([id]); expect(messages()).toMatchObject([{ title: 'Gold 30' }]);
    vi.advanceTimersByTime(3000); queue.push(gold(40));
    expect(messages()).toMatchObject([{ title: 'Gold 70' }]);
    vi.advanceTimersByTime(1000); expect(visible.size).toBe(0);
  });
  it('sums same-profile gold credits across achievement and quest sources with different icons', () => {
    const { queue, messages } = setup(); queue.push(gold(20, 'gold-credit:p1'));
    queue.push({ gain: 'quest:points', title: '+5 gold', sub: 'Quest', merge: { kind: 'gold-credit:p1', amount: 5, title: total => `+${total} gold` } });
    expect(messages()).toMatchObject([{ title: 'Gold 25', sub: 'Quest' }]);
    queue.push(gold(10, 'gold-credit:p2')); expect(messages()).toHaveLength(2);
  });
  it('merges waiting events without reordering other kinds or consuming extra queue slots', () => {
    const { queue, messages } = setup(); queue.setLimit(1); queue.push('Blocker');
    queue.push(gold(20)); queue.push(gold(1, 'other-kind')); queue.push(gold(50));
    vi.advanceTimersByTime(4000); expect(messages()).toMatchObject([{ title: 'Gold 70' }]);
    vi.advanceTimersByTime(4000); expect(messages()).toMatchObject([{ title: 'Gold 1' }]);
  });
  it('retains individual close handles and suppresses hidden constituents', () => {
    const { queue, messages } = setup(); let enabled = true;
    queue.push(quest('First')); const close = queue.push(quest('Second', undefined, () => enabled));
    expect(messages()).toMatchObject([{ title: 'Quest complete ×2' }]);
    enabled = false; queue.refresh(); expect(messages()).toMatchObject([{ title: 'Quest complete', sub: 'First' }]);
    close(); expect(messages()).toMatchObject([{ sub: 'First' }]);
  });
  it('keeps waiting merge handles independent before a slot opens', () => {
    const { queue, messages } = setup(); queue.setPaused(true);
    const close = queue.push(gold(20)); queue.push(gold(50)); close();
    queue.setPaused(false); expect(messages()).toMatchObject([{ title: 'Gold 50' }]);
  });
  it('keeps equal string events independently closeable', () => {
    const { queue, messages } = setup(); const closeA = queue.push('Saved'), closeB = queue.push('Saved');
    expect(messages()).toEqual(['Saved ×2']); closeA(); expect(messages()).toEqual(['Saved']);
    closeA(); expect(messages()).toEqual(['Saved']); closeB(); expect(messages()).toEqual([]);
  });
  it('holds merged timers during a presentation and allows later events after expiry', () => {
    const { queue, visible, messages } = setup(); queue.push(gold(10)); queue.setPaused(true); queue.push(gold(20));
    vi.advanceTimersByTime(12000); expect(visible.size).toBe(1);
    queue.setPaused(false); vi.advanceTimersByTime(4000); expect(visible.size).toBe(0);
    queue.push(gold(5)); expect(messages()).toMatchObject([{ title: 'Gold 5' }]);
  });
});
