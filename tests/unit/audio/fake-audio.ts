/** A recording stand-in for the Web Audio graph: every node keeps the values and times the code scheduled. */
export class FakeParam {
  value = 0;
  readonly events: { kind: string; value: number; at: number; from?: number; curve?: Float32Array }[] = [];
  setValueAtTime(value: number, at: number) { this.events.push({ kind: 'set', value, at }); this.value = value; return this; }
  exponentialRampToValueAtTime(value: number, at: number) { this.events.push({ kind: 'exp', value, at }); return this; }
  linearRampToValueAtTime(value: number, at: number) { this.events.push({ kind: 'lin', value, at }); return this; }
  /** `value` is where the curve ends, `at` when it ends, `from` when it starts. */
  setValueCurveAtTime(curve: Float32Array, from: number, seconds: number) { this.events.push({ kind: 'curve', value: curve.at(-1)!, at: from + seconds, from, curve }); return this; }
  cancelScheduledValues(at: number) { this.events.push({ kind: 'cancel', value: NaN, at }); return this; }
  /** The loudest value any event aims for. */
  peak(): number { return Math.max(0, ...this.events.filter(e => e.kind !== 'cancel').map(e => e.value)); }
}

export interface FakeSource { kind: 'osc' | 'buffer'; type: string; frequency: FakeParam; playbackRate: FakeParam; buffer: unknown; loop: boolean; loopStart: number; loopEnd: number; startAt: number | null; offset: number | null; stopAt: number | null; context: FakeAudioContext; connect<T>(n: T): T }
export interface FakeGain { gain: FakeParam; context: FakeAudioContext; connect<T>(n: T): T }

export class FakeAudioContext {
  static made: FakeAudioContext[] = [];
  static decode: (bytes: ArrayBuffer) => Promise<unknown> = () => Promise.reject(new Error('no decoder'));
  state: AudioContextState = 'running';
  currentTime = 0;
  readonly sampleRate = 48000;
  readonly destination = { connect: <T>(n: T) => n };
  readonly gains: FakeGain[] = [];
  readonly sources: FakeSource[] = [];
  constructor() { FakeAudioContext.made.push(this); }
  resume() { this.state = 'running'; return Promise.resolve(); }
  createGain(): FakeGain { const g = { gain: new FakeParam(), context: this, connect: <T>(n: T) => n }; this.gains.push(g); return g; }
  private source(kind: FakeSource['kind']): FakeSource {
    const s: FakeSource = {
      kind, type: '', frequency: new FakeParam(), playbackRate: new FakeParam(), buffer: null, loop: false, loopStart: 0, loopEnd: 0, startAt: null, offset: null, stopAt: null, context: this,
      connect: <T>(n: T) => n,
    };
    Object.assign(s, { start: (at = 0, offset?: number) => { s.startAt = at; s.offset = offset ?? null; }, stop: (at = 0) => { s.stopAt = at; } });
    this.sources.push(s);
    return s;
  }
  createOscillator() { return this.source('osc'); }
  createBufferSource() { return this.source('buffer'); }
  createWaveShaper() { return { curve: null, connect: <T>(n: T) => n }; }
  createBiquadFilter() { return { type: '', frequency: new FakeParam(), Q: new FakeParam(), connect: <T>(n: T) => n }; }
  createBuffer(channels: number, length: number) { const data = Array.from({ length: channels }, () => new Float32Array(length)); return { numberOfChannels: channels, length, getChannelData: (i: number) => data[i]! }; }
  decodeAudioData(bytes: ArrayBuffer) { return FakeAudioContext.decode(bytes); }
}

/** Length of what was scheduled from `t0`: the last stop of any oscillator or buffer source. */
export const lengthOf = (ac: FakeAudioContext, t0 = 0): number => Math.max(0, ...ac.sources.map(s => (s.stopAt ?? t0) - t0));
/** Loudest gain any node aims for; bus gains are set through `.value` and carry no events. */
export const peakOf = (ac: FakeAudioContext): number => Math.max(0, ...ac.gains.map(g => g.gain.peak()));
