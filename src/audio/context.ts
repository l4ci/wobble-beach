import { MAX_VOLUME } from '../config/constants';
/**
 * Music volume before a save is read, and of a save without one (it is the `defaults` of `loadSettings`). Builds for the
 * test suites (`WB_DEBUG_HOOK=1`) start silent, so a spec page does not fetch and decode the 3 MB menu track (about 74 MB
 * of samples) after its first click (#2348); a music spec turns it on. Here, not in `storage/`: the server compiles that.
 */
// `typeof`: Node tools (the UI-library checker) load this module without the Vite define; a build replaces the name.
export const defaultMusicVolume = (testBuild: boolean = typeof __WB_DEBUG_HOOK__ !== 'undefined' && __WB_DEBUG_HOOK__): number => testBuild ? 0 : MAX_VOLUME;
/** Mute and the four volumes (settings `AUDIO_FIELDS`). Mute silences every bus. */
export const audio = { muted: false, volume: MAX_VOLUME, ambienceVolume: MAX_VOLUME, uiVolume: MAX_VOLUME, musicVolume: defaultMusicVolume() };
let actx: AudioContext | null = null;
/** True once the player has pressed something: browsers let audio start only after a gesture (#2304). */
let gesture = false;
/** Quadratic taper: equal steps sound about equally spaced; MAX_VOLUME is unity gain, the old loudness. */
export const volumeGain = (v: number): number => (v / MAX_VOLUME) ** 2;

/**
 * Output buses: match and scene effects, the arena background with the crowd (#2878, #2880), menu sounds (#2299), menu music
 * (#2315). Each has its own volume.
 */
export type Bus = 'fx' | 'ambience' | 'ui' | 'music';
/** Music sits below the effects at equal slider positions: the track is mastered loud, the effects are short peaks. */
const MUSIC_LEVEL = 0.35;
/** Mute closes the effects, the background and the crowd at once, tails included (#2877); the music fades out by itself. */
const busVolume = (bus: Bus): number => bus === 'fx' || bus === 'ambience' ? (audio.muted ? 0 : volumeGain(bus === 'fx' ? audio.volume : audio.ambienceVolume)) : bus === 'ui' ? volumeGain(audio.uiVolume) : volumeGain(audio.musicVolume) * MUSIC_LEVEL;
const buses = new Map<Bus, GainNode>();
/** Below this level (1 is full scale) the effects pass unchanged; the loudest single sound stays under it. */
const LIMIT_FROM = 0.9;
/**
 * Input of a safety limit in front of `out` (#2877): sounds that fall together and pass 0.9 are rounded off below full scale
 * instead of clipping. A fixed curve, so it adds no delay and leaves everything below 0.9 as it is. The curve covers twice
 * full scale, hence the halved input.
 */
export function limited(ac: BaseAudioContext, out: AudioNode): AudioNode {
  const half = ac.createGain(), shaper = ac.createWaveShaper(), steps = 2000, room = 1 - LIMIT_FROM;
  half.gain.value = 0.5;
  shaper.curve = Float32Array.from({ length: 2 * steps + 1 }, (_, i) => {
    const x = (i - steps) / steps * 2, over = Math.abs(x) - LIMIT_FROM;
    return over <= 0 ? x : Math.sign(x) * (LIMIT_FROM + room * Math.tanh(over / room));
  });
  half.connect(shaper).connect(out);
  return half;
}
let limiter: AudioNode | null = null;
/** Effects, background and crowd share one limit, so their sum stays below full scale too. */
const matchLimit = (ac: AudioContext): AudioNode => limiter?.context === ac ? limiter : limiter = limited(ac, ac.destination);
/** Single output of every sound of `bus`; its volume setting only moves this gain. */
export function busOut(ac: AudioContext, bus: Bus): AudioNode {
  let g = buses.get(bus);
  if (!g || g.context !== ac) { g = ac.createGain(); g.connect(bus === 'fx' || bus === 'ambience' ? matchLimit(ac) : ac.destination); buses.set(bus, g); }
  g.gain.value = busVolume(bus);
  return g;
}
/** Single output of every effect; the volume setting only moves this gain. */
export const audioOut = (ac: AudioContext): AudioNode => busOut(ac, 'fx');

const listeners: (() => void)[] = [];
/** Called after mute or a volume changes, and after the first gesture: the music starts, stops or follows. */
export function onAudioChange(fn: () => void): void { listeners.push(fn); }
function changed(): void {
  for (const [bus, g] of buses) g.gain.value = busVolume(bus);   // at once, also for tails that still play
  for (const fn of listeners) fn();
}
export function setVolume(v: number): void { audio.volume = v; changed(); }
export function setAmbienceVolume(v: number): void { audio.ambienceVolume = v; changed(); }
export function setUiVolume(v: number): void { audio.uiVolume = v; changed(); }
export function setMusicVolume(v: number): void { audio.musicVolume = v; changed(); }
export function setMuted(m: boolean): void { audio.muted = m; changed(); }

// legacy: Safari < 14.1 only ships webkitAudioContext
function newAudioContext(): AudioContext {
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  return new Ctor();
}

export const gestureSeen = (): boolean => gesture;

/** A hidden tab keeps the context this long (#3170): a quick tab switch changes nothing, and fades and short tails end first. */
export const SUSPEND_AFTER_HIDDEN_MS = 2000;
let suspendTimer: ReturnType<typeof setTimeout> | null = null;
/** True while a hidden tab holds the context suspended. Nothing is scheduled then: it would all play at once on return. */
let parked = false;
const suspend = (ac: AudioContext): void => { void ac.suspend().catch(() => {}); };
/** A refused resume leaves the context as it is; the next gesture tries again (`installAudioUnlock`). */
const resume = (ac: AudioContext): void => { void ac.resume().then(() => { if (parked) suspend(ac); }).catch(() => {}); };

/**
 * The tab is hidden or shown again: suspends shortly after hiding, resumes on return an unlocked context without a new
 * gesture. `keepOn` is asked once, when the delay ends: true leaves the engine on until the next hide.
 */
export function setAudioHidden(hidden: boolean, keepOn: () => boolean = () => false): void {
  if (suspendTimer !== null) clearTimeout(suspendTimer);
  suspendTimer = null;
  if (hidden) {
    suspendTimer = setTimeout(() => {
      suspendTimer = null;
      if (keepOn()) return;
      parked = true;
      if (actx) suspend(actx);
    }, SUSPEND_AFTER_HIDDEN_MS);
    return;
  }
  // `state` changes after `suspend()` settles, so a return right after the pause may still read 'running'.
  const was = parked;
  parked = false;
  if (actx && gesture && (was || actx.state !== 'running')) resume(actx);
}

/**
 * Called from inside a gesture (#2304): creates or resumes the context. Also while muted, so unmuting later needs no
 * second gesture. Starts no sound: `resume()` inside the gesture unlocks current browsers, iOS Safari included, and a silent
 * sound per gesture event would be a source on every press. True when the context already runs.
 */
export function unlockAudio(): boolean {
  const first = !gesture;
  gesture = true;
  try {
    if (parked) return false;   // a click made by code in a hidden tab
    actx = actx || newAudioContext();
    if (actx.state === 'running') return true;
    resume(actx);
    return false;
  } catch (e) { return false; } finally { if (first) for (const fn of listeners) fn(); }
}

export function beep(freq: number, dur = 0.06, type: OscillatorType = 'square', vol = 0.08): void {
  const ac = audioCtx();
  if (!ac) return;
  try {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
    o.connect(g).connect(audioOut(ac));
    o.start(); o.stop(ac.currentTime + dur);
  } catch (e) {}
}

export function audioCtx(): AudioContext | null {
  if (audio.muted || parked) return null;
  try { actx = actx || newAudioContext(); if (actx.state === 'suspended') resume(actx); return actx; } catch (e) { return null; }
}
let noiseBuf: AudioBuffer | null = null;
export function noiseBurst(ac: AudioContext, t0: number, dur: number, freq: number, q: number, vol: number): void {
  if (!noiseBuf) { noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const src = ac.createBufferSource(); src.buffer = noiseBuf;
  const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ac.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(audioOut(ac)); src.start(t0); src.stop(t0 + dur);
}
// Helper: one tone with a frequency sweep; `out` defaults to the effects bus
export function tone(ac: AudioContext, t0: number, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, lp?: number, out: AudioNode = audioOut(ac)): void {
  const o = ac.createOscillator(), g = ac.createGain(); o.type = type;
  o.frequency.setValueAtTime(f0, t0); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  if (lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; o.connect(f).connect(g); } else o.connect(g);
  g.connect(out); o.start(t0); o.stop(t0 + dur + 0.02);
}
/** Percussive tone: 5 ms attack, pitch slides f0 to f1 over 70 % of the length; `out` defaults to the effects bus. */
export function knock(ac: AudioContext, t0: number, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, out: AudioNode = audioOut(ac)): void {
  const o = ac.createOscillator(), g = ac.createGain(); o.type = type;
  o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + dur * 0.7);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(out); o.start(t0); o.stop(t0 + dur + 0.02);
}
