/** Playback of the new sounds: loads the recordings, and plays them with pitch, filter and bend. */
const urls = import.meta.glob<string>('../sounds/*.mp3', { eager: true, query: '?url', import: 'default' });
export const SAMPLE_NAMES = Object.keys(urls).map(path => path.slice(path.lastIndexOf('/') + 1, -4)).sort();

export interface Sample { buffer: AudioBuffer; start: number }
export type Samples = Map<string, Sample>;

/** Seconds of encoder padding in front of the sound. Browsers differ in how much of it they cut, so it is measured. */
function soundStart(data: Float32Array, rate: number): number {
  let peak = 0;
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  const first = data.findIndex(v => Math.abs(v) > peak * 0.03);
  return Math.max(0, first / rate - 0.0005);
}

async function loadSample(ctx: BaseAudioContext, name: string): Promise<Sample> {
  const response = await fetch(urls[`../sounds/${name}.mp3`]!);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
  return { buffer, start: soundStart(buffer.getChannelData(0), buffer.sampleRate) };
}
/** Everything but the backgrounds. Those load one by one, when their arena is chosen. */
export async function loadSamples(ctx: BaseAudioContext): Promise<Samples> {
  return new Map(await Promise.all(SAMPLE_NAMES.filter(name => !name.startsWith('bed-')).map(async (name): Promise<[string, Sample]> => [name, await loadSample(ctx, name)])));
}
const loading = new Map<string, Promise<void>>();
/** Loads one background once, also when two callers ask at the same time. After an error the next call tries again. */
export function loadBed(ctx: BaseAudioContext, samples: Samples, name: string): Promise<void> {
  if (samples.has(name)) return Promise.resolve();
  const load = loading.get(name) ?? loadSample(ctx, name).then(sample => { samples.set(name, sample); }).finally(() => loading.delete(name));
  loading.set(name, load);
  return load;
}

export interface Buses { fx: AudioNode; crowd: AudioNode; bed: AudioNode }
export interface Shot {
  /** Decibels. */
  gain?: number;
  /** Speed and pitch; 2 is an octave up. */
  rate?: number;
  /** Cartoon bend: the pitch starts at `rate * bend` and settles at `rate` within `bendTime` seconds. */
  bend?: number;
  bendTime?: number;
  lowpass?: number;
  bus?: keyof Buses;
  /** Seconds after which the sound fades out. */
  cut?: number;
}

export const db = (value: number): number => 10 ** (value / 20);

export class Kit {
  constructor(readonly ctx: BaseAudioContext, readonly samples: Samples, readonly buses: Buses, readonly rand: () => number = Math.random) {}

  shot(name: string, at: number, { gain = 0, rate = 1, bend = 1, bendTime = 0.06, lowpass, bus = 'fx', cut }: Shot = {}): void {
    const sample = this.samples.get(name);
    if (!sample) throw new Error(`Unknown sample ${name}`);
    const source = this.ctx.createBufferSource(), level = this.ctx.createGain();
    source.buffer = sample.buffer;
    source.playbackRate.setValueAtTime(rate * bend, at);
    if (bend !== 1) source.playbackRate.exponentialRampToValueAtTime(rate, at + bendTime);
    level.gain.setValueAtTime(db(gain), at);
    if (cut !== undefined) { level.gain.setValueAtTime(db(gain), at + cut); level.gain.exponentialRampToValueAtTime(0.0001, at + cut + 0.25); }
    let node: AudioNode = source;
    if (lowpass) { const filter = this.ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = lowpass; filter.Q.value = 0.5; node = node.connect(filter); }
    node.connect(level).connect(this.buses[bus]);
    source.start(at, sample.start);
    if (cut !== undefined) source.stop(at + cut + 0.26);
  }

  /** The synthetic layer: a soft tone that bends through `notes` like rubber. It never plays without a recording. */
  rubber(at: number, notes: readonly number[], length: number, gain: number): void {
    const osc = this.ctx.createOscillator(), level = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(notes[0]!, at);
    notes.slice(1).forEach((f, i) => osc.frequency.exponentialRampToValueAtTime(f, at + length * (i + 1) / (notes.length - 1)));
    level.gain.setValueAtTime(0.0001, at);
    level.gain.exponentialRampToValueAtTime(db(gain), at + 0.006);
    level.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(level).connect(this.buses.fx);
    osc.start(at); osc.stop(at + length + 0.01);
  }

  /** A small random step around 1, for pitch. */
  vary(amount: number): number { return 1 + (this.rand() * 2 - 1) * amount; }
}

/** Loops a background without a gap: its last second blends into its first one. Returns a stop function. */
export function playBed(kit: Kit, name: string, at: number, gain: number): (when: number) => void {
  const { ctx } = kit, { buffer, start } = kit.samples.get(name)!;
  const rate = buffer.sampleRate, from = Math.ceil(start * rate) + 200, data = buffer.getChannelData(0).slice(from, -2400), blend = rate;
  const loop = ctx.createBuffer(1, data.length - blend, rate), out = loop.getChannelData(0);
  out.set(data.subarray(0, out.length));
  for (let i = 0; i < blend; i++) {
    const angle = i / blend * Math.PI / 2;
    out[i] = data[i]! * Math.sin(angle) + data[out.length + i]! * Math.cos(angle);
  }
  const source = ctx.createBufferSource(), level = ctx.createGain();
  source.buffer = loop; source.loop = true;
  level.gain.setValueAtTime(0.0001, at); level.gain.exponentialRampToValueAtTime(db(gain), at + 0.8);
  source.connect(level).connect(kit.buses.bed); source.start(at, kit.rand() * 4);
  return when => {
    level.gain.cancelScheduledValues(when); level.gain.setValueAtTime(db(gain), when);
    level.gain.exponentialRampToValueAtTime(0.0001, when + 0.6); source.stop(when + 0.65);
  };
}
