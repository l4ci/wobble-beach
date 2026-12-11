import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The browser's audio context as far as the unlock touches it: suspended until a gesture resumes it. */
class FakeContext {
  static made: FakeContext[] = [];
  state: AudioContextState = 'suspended';
  readonly destination = {};
  readonly currentTime = 0;
  readonly sampleRate = 48000;
  readonly resume = vi.fn(() => { this.state = 'running'; return Promise.resolve(); });
  readonly played: unknown[] = [];
  constructor() { FakeContext.made.push(this); }
  createBuffer() { return {}; }
  createBufferSource() {
    const src = { buffer: null as unknown, connect: () => src, start: () => { this.played.push(src); } };
    return src;
  }
}

/** A document stand-in: the unlock listens on the whole page, so the press target never matters. */
const page = (): EventTarget => new EventTarget();

async function load() {
  vi.resetModules();
  const context = await import('../../../src/audio/context');
  const { installAudioUnlock, unlockOnPadPress } = await import('../../../src/audio/unlock');
  return { context, installAudioUnlock, unlockOnPadPress };
}

describe('audio unlock on the first gesture (#2304)', () => {
  beforeEach(() => {
    FakeContext.made = [];
    vi.stubGlobal('window', { AudioContext: FakeContext });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('a key press anywhere in the page resumes the audio context', async () => {
    const { installAudioUnlock } = await load();
    const doc = page();
    installAudioUnlock(doc);
    doc.dispatchEvent(new Event('keydown'));
    expect(FakeContext.made).toHaveLength(1);
    expect(FakeContext.made[0]!.resume).toHaveBeenCalled();
    expect(FakeContext.made[0]!.state).toBe('running');
  });

  it('a pointer press outside the canvas (an HTML menu button) resumes it without starting a sound', async () => {
    const { installAudioUnlock } = await load();
    const doc = page();
    installAudioUnlock(doc);
    doc.dispatchEvent(new Event('pointerdown'));
    const ac = FakeContext.made[0];
    expect(ac?.resume).toHaveBeenCalled();
    expect(ac?.played).toHaveLength(0);   // a press that is no game sound starts no source (counted by the browser specs)
  });

  it('unlocks while muted too, so unmuting later needs no second gesture', async () => {
    const { context, installAudioUnlock } = await load();
    context.audio.muted = true;
    const doc = page();
    installAudioUnlock(doc);
    doc.dispatchEvent(new Event('touchend'));
    expect(FakeContext.made[0]?.state).toBe('running');
  });

  it('a later gesture resumes a context the browser suspended again (iOS interruption)', async () => {
    const { installAudioUnlock } = await load();
    const doc = page();
    installAudioUnlock(doc);
    doc.dispatchEvent(new Event('keydown'));
    const ac = FakeContext.made[0];
    if (ac) ac.state = 'suspended';
    doc.dispatchEvent(new Event('click'));
    expect(FakeContext.made).toHaveLength(1);
    expect(ac?.resume).toHaveBeenCalledTimes(2);
  });

  it('a gamepad button counts as the first gesture as well', async () => {
    const { unlockOnPadPress } = await load();
    const pads = [{ buttons: [{ pressed: false }, { pressed: true }] }] as unknown as Gamepad[];
    unlockOnPadPress(pads);
    expect(FakeContext.made[0]?.resume).toHaveBeenCalled();
  });
});
