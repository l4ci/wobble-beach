import { MAX_VOLUME } from '../config/constants';
export const audio = { muted: false, volume: MAX_VOLUME };
let actx: AudioContext | null = null;
let master: GainNode | null = null;
/** Quadratic taper: equal steps sound about equally spaced; MAX_VOLUME is unity gain, the old loudness. */
export const volumeGain = (v: number): number => (v / MAX_VOLUME) ** 2;
/** Single output of every effect; the volume setting only moves this gain. */
export function audioOut(ac: AudioContext): AudioNode {
  if (!master || master.context !== ac) { master = ac.createGain(); master.connect(ac.destination); }
  master.gain.value = volumeGain(audio.volume);
  return master;
}
/** Applies a new volume at once, also to tails that still play. */
export function setVolume(v: number): void {
  audio.volume = v;
  if (master) master.gain.value = volumeGain(v);
}
// legacy: Safari < 14.1 only ships webkitAudioContext
function newAudioContext(): AudioContext {
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  return new Ctor();
}
export function beep(freq: number, dur = 0.06, type: OscillatorType = 'square', vol = 0.08): void {
  if (audio.muted) return;
  try {
    actx = actx || newAudioContext();
    if (actx.state === 'suspended') void actx.resume().catch(() => {});
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
    o.connect(g).connect(audioOut(actx));
    o.start(); o.stop(actx.currentTime + dur);
  } catch (e) {}
}

export function audioCtx(): AudioContext | null {
  if (audio.muted) return null;
  try { actx = actx || newAudioContext(); if (actx.state === 'suspended') void actx.resume().catch(() => {}); return actx; } catch (e) { return null; }
}
let noiseBuf: AudioBuffer | null = null;
export function noiseBurst(ac: AudioContext, t0: number, dur: number, freq: number, q: number, vol: number): void {
  if (!noiseBuf) { noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const src = ac.createBufferSource(); src.buffer = noiseBuf;
  const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ac.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(audioOut(ac)); src.start(t0); src.stop(t0 + dur);
}
// kleiner Helfer: ein Ton mit Frequenzverlauf
export function tone(ac: AudioContext, t0: number, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, lp?: number): void {
  const o = ac.createOscillator(), g = ac.createGain(); o.type = type;
  o.frequency.setValueAtTime(f0, t0); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  if (lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; o.connect(f).connect(g); } else o.connect(g);
  g.connect(audioOut(ac)); o.start(t0); o.stop(t0 + dur + 0.02);
}
/** Percussive tone: 5 ms attack, pitch slides f0 to f1 over 70 % of the length. */
export function knock(ac: AudioContext, t0: number, type: OscillatorType, f0: number, f1: number, dur: number, vol: number): void {
  const o = ac.createOscillator(), g = ac.createGain(); o.type = type;
  o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + dur * 0.7);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(audioOut(ac)); o.start(t0); o.stop(t0 + dur + 0.02);
}
