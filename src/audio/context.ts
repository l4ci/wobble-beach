export const audio = { muted: false };
let actx: AudioContext | null = null;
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
    o.connect(g).connect(actx.destination);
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
  src.connect(f).connect(g).connect(ac.destination); src.start(t0); src.stop(t0 + dur);
}
// kleiner Helfer: ein Ton mit Frequenzverlauf
export function tone(ac: AudioContext, t0: number, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, lp?: number): void {
  const o = ac.createOscillator(), g = ac.createGain(); o.type = type;
  o.frequency.setValueAtTime(f0, t0); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  if (lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; o.connect(f).connect(g); } else o.connect(g);
  g.connect(ac.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
