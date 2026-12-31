import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A context whose `state` changes only when a call settles, like the browser's. */
class FakeContext {
  static made: FakeContext[] = [];
  state: AudioContextState = 'suspended';
  refuse = false;
  /** Set to hold back the next `resume()` until `release()` is called. */
  hold = false;
  release = (): void => {};
  readonly resume = vi.fn(() => {
    if (this.refuse) return Promise.reject(new Error('NotAllowedError'));
    if (!this.hold) return Promise.resolve().then(() => { this.state = 'running'; });
    return new Promise<void>(done => { this.release = () => { this.state = 'running'; done(); }; });
  });
  readonly suspend = vi.fn(() => Promise.resolve().then(() => { this.state = 'suspended'; }));
  constructor() { FakeContext.made.push(this); }
}

async function load() {
  vi.resetModules();
  return import('../../../src/audio/context');
}
const settle = () => vi.advanceTimersByTimeAsync(0);
const ac = (): FakeContext => FakeContext.made[0]!;

describe('the audio context of a hidden tab (#3170)', () => {
  beforeEach(() => {
    FakeContext.made = [];
    vi.useFakeTimers();
    vi.stubGlobal('window', { AudioContext: FakeContext });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  async function unlocked() {
    const context = await load();
    context.unlockAudio();
    await settle();
    ac().resume.mockClear();
    return context;
  }

  it('suspends after the delay and resumes on return without a gesture', async () => {
    const context = await unlocked();
    context.setAudioHidden(true);
    await vi.advanceTimersByTimeAsync(context.SUSPEND_AFTER_HIDDEN_MS - 1);
    expect(ac().suspend).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(ac().state).toBe('suspended');
    context.setAudioHidden(false);
    await settle();
    expect(ac().state).toBe('running');
  });

  it('a quick tab switch does not suspend', async () => {
    const context = await unlocked();
    context.setAudioHidden(true);
    await vi.advanceTimersByTimeAsync(context.SUSPEND_AFTER_HIDDEN_MS / 2);
    context.setAudioHidden(false);
    await vi.advanceTimersByTimeAsync(context.SUSPEND_AFTER_HIDDEN_MS * 2);
    expect(ac().suspend).not.toHaveBeenCalled();
    expect(ac().resume).not.toHaveBeenCalled();
  });

  it('hands out no context while paused, so nothing is scheduled for the return', async () => {
    const context = await unlocked();
    context.setAudioHidden(true);
    await vi.advanceTimersByTimeAsync(context.SUSPEND_AFTER_HIDDEN_MS);
    expect(context.audioCtx()).toBeNull();
    expect(context.unlockAudio()).toBe(false);
    expect(ac().resume).not.toHaveBeenCalled();
    context.setAudioHidden(false);
    expect(context.audioCtx()).not.toBeNull();
  });

  it('resumes when the return comes before the suspension has settled', async () => {
    const context = await unlocked();
    context.setAudioHidden(true);
    vi.advanceTimersByTime(context.SUSPEND_AFTER_HIDDEN_MS);
    expect(ac().state).toBe('running');
    context.setAudioHidden(false);
    await settle();
    expect(ac().state).toBe('running');
    expect(ac().resume).toHaveBeenCalledTimes(1);
  });

  it('a resume that is pending while the tab hides again ends suspended', async () => {
    const context = await unlocked();
    context.setAudioHidden(true);
    await vi.advanceTimersByTimeAsync(context.SUSPEND_AFTER_HIDDEN_MS);
    ac().hold = true;
    context.setAudioHidden(false);
    context.setAudioHidden(true);
    await vi.advanceTimersByTimeAsync(context.SUSPEND_AFTER_HIDDEN_MS);
    ac().release();
    await settle();
    expect(ac().state).toBe('suspended');
  });

  it('after a refused resume the next tap unlocks', async () => {
    const context = await unlocked();
    context.setAudioHidden(true);
    await vi.advanceTimersByTimeAsync(context.SUSPEND_AFTER_HIDDEN_MS);
    ac().refuse = true;
    context.setAudioHidden(false);
    await settle();
    expect(ac().state).toBe('suspended');
    ac().refuse = false;
    context.unlockAudio();
    await settle();
    expect(ac().state).toBe('running');
  });

  it('never resumes a context the player has not unlocked', async () => {
    const context = await load();
    context.audioCtx();   // created by a sound before any gesture
    ac().state = 'suspended';
    ac().resume.mockClear();
    context.setAudioHidden(true);
    await vi.advanceTimersByTimeAsync(context.SUSPEND_AFTER_HIDDEN_MS);
    context.setAudioHidden(false);
    expect(ac().resume).not.toHaveBeenCalled();
  });

  it('stays on while something online is open, and suspends at the next hide when idle', async () => {
    const context = await unlocked();
    let open = true;   // a waiting room
    context.setAudioHidden(true, () => open);
    await vi.advanceTimersByTimeAsync(context.SUSPEND_AFTER_HIDDEN_MS);
    expect(ac().suspend).not.toHaveBeenCalled();
    expect(context.audioCtx()).not.toBeNull();
    open = false;
    await vi.advanceTimersByTimeAsync(context.SUSPEND_AFTER_HIDDEN_MS);
    expect(ac().suspend).not.toHaveBeenCalled();   // asked once per hide
    context.setAudioHidden(false, () => open);
    context.setAudioHidden(true, () => open);
    await vi.advanceTimersByTimeAsync(context.SUSPEND_AFTER_HIDDEN_MS);
    expect(ac().state).toBe('suspended');
  });

  it('creates no context for a tab that never had one', async () => {
    const context = await load();
    context.setAudioHidden(true);
    await vi.advanceTimersByTimeAsync(context.SUSPEND_AFTER_HIDDEN_MS);
    context.audioCtx();
    context.setAudioHidden(false);
    expect(FakeContext.made).toHaveLength(0);
  });
});
