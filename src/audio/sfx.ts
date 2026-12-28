import { audioCtx, audioOut, noiseBurst, tone } from './context';

// Click in the sand: short, dull crunch
export function sandCrunch(): void {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  noiseBurst(ac, t0, 0.09, 900, 0.8, 0.12); noiseBurst(ac, t0 + 0.03, 0.12, 500, 1.2, 0.08);
}
// Click in the water: splash, a bright spray + two small "blubs"
export function splash(): void {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  for (const [dt, f] of [[0.0, 480], [0.09, 700], [0.17, 620]]) {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine';
    o.frequency.setValueAtTime(f, t0 + dt); o.frequency.exponentialRampToValueAtTime(f * 1.6, t0 + dt + 0.07);
    g.gain.setValueAtTime(0.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(0.09, t0 + dt + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.09);
    o.connect(g).connect(audioOut(ac)); o.start(t0 + dt); o.stop(t0 + dt + 0.1);
  }
}
// Ball contact: dull "plop" (sine with falling pitch) + short leather slap (filtered noise)
export function thump(pitch: number, voice: { gain: number; variant: 0 | 1 | 2 } = { gain: 1, variant: 1 }): void {
  const ac = audioCtx(); if (!ac) return;
  const t0 = ac.currentTime;
  const duration = [.14, .16, .18][voice.variant]!;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(pitch, t0); o.frequency.exponentialRampToValueAtTime(pitch * 0.4, t0 + 0.12);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.35 * voice.gain, t0 + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  o.connect(g).connect(audioOut(ac)); o.start(t0); o.stop(t0 + duration + .01);
  noiseBurst(ac, t0, 0.05, [1500, 1800, 2100][voice.variant]!, 0.8, 0.12 * voice.gain);
}
// Sun: short, bright bell · post: hollow metal knock
export function sunDing(): void {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  for (const [f, d] of [[1760, 0], [2217, 0.02]]) {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.12, t0 + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.5);
    o.connect(g).connect(audioOut(ac)); o.start(t0 + d); o.stop(t0 + d + 0.55);
  }
}
export function flagFlap(): void { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; for (let i = 0; i < 4; i++) noiseBurst(ac, t0 + i * 0.07, 0.05, 1400, 1.2, 0.07); }
export function gullCry(): void { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; tone(ac, t0, 'sawtooth', 1150, 720, 0.28, 0.035, 2600); tone(ac, t0 + 0.32, 'sawtooth', 1000, 650, 0.22, 0.03, 2600); }
export function tweet(): void { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; for (let i = 0; i < 3; i++) tone(ac, t0 + i * 0.09, 'sine', 2600 + i * 300, 3400, 0.07, 0.05); }
export function heronCroak(): void { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; tone(ac, t0, 'square', 170, 120, 0.18, 0.05, 700); tone(ac, t0 + 0.22, 'square', 160, 110, 0.16, 0.04, 700); }
export function crabClack(): void { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; for (let i = 0; i < 3; i++) noiseBurst(ac, t0 + i * 0.09, 0.025, 3200, 4, 0.09); }
export function bellDing(): void { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; for (const d of [0, 0.28]) { tone(ac, t0 + d, 'sine', 1900, 1900, 0.5, 0.07); tone(ac, t0 + d, 'sine', 2850, 2850, 0.3, 0.03); } }
export function shipHorn(): void { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; tone(ac, t0, 'sawtooth', 92, 88, 0.9, 0.09, 380); tone(ac, t0, 'sawtooth', 138, 132, 0.9, 0.05, 380); }
export function whistle(): void { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; tone(ac, t0, 'sine', 1500, 2300, 0.14, 0.06); tone(ac, t0 + 0.16, 'sine', 2300, 1400, 0.18, 0.06); }
export function sealSnort(): void { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; noiseBurst(ac, t0, 0.22, 320, 0.8, 0.1); tone(ac, t0, 'sawtooth', 110, 70, 0.25, 0.05, 300); }
export function whaleBlow(): void { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; noiseBurst(ac, t0, 0.7, 700, 0.6, 0.05); }
export function dolphinSplash(): void { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; noiseBurst(ac, t0, 0.2, 2600, 1, 0.06); tone(ac, t0 + 0.02, 'sine', 2400, 3600, 0.12, 0.03); }
export function postKnock(): void {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  const o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle';
  o.frequency.setValueAtTime(520, t0); o.frequency.exponentialRampToValueAtTime(180, t0 + 0.08);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
  o.connect(g).connect(audioOut(ac)); o.start(t0); o.stop(t0 + 0.15);
  noiseBurst(ac, t0, 0.04, 2500, 1.2, 0.1);
  // short metallic ring-out
  const o2 = ac.createOscillator(), g2 = ac.createGain(); o2.type = 'sine'; o2.frequency.value = 1320;
  g2.gain.setValueAtTime(0.0001, t0); g2.gain.exponentialRampToValueAtTime(0.05, t0 + 0.01); g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
  o2.connect(g2).connect(audioOut(ac)); o2.start(t0); o2.stop(t0 + 0.36);
}
// Point: short tune (rising for you, falling for the bot)
// Referee whistle (pea whistle): two close tones + fast trill modulation + air noise
export function refWhistle(ac: AudioContext, t0: number, dur: number, vol: number): void {
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02); g.gain.setValueAtTime(vol, t0 + dur - 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  const trill = ac.createGain(); trill.gain.value = 0.55;
  const lfo = ac.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 38;
  const lg = ac.createGain(); lg.gain.value = 0.45; lfo.connect(lg).connect(trill.gain); lfo.start(t0); lfo.stop(t0 + dur);
  for (const f of [2520, 2680]) { const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(trill); o.start(t0); o.stop(t0 + dur); }
  trill.connect(g).connect(audioOut(ac));
  noiseBurst(ac, t0, dur, 2600, 2.5, vol * 0.35);
}
// Match end: final whistle, two short and one long (same for all modes)
export function jingle(): void {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  refWhistle(ac, t0, 0.12, 0.11); refWhistle(ac, t0 + 0.18, 0.12, 0.11); refWhistle(ac, t0 + 0.38, 0.47, 0.12);
}
// Cloud tapped: soft "fwump"
export function cloudFwump(): void {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  noiseBurst(ac, t0, 0.25, 260, 0.7, 0.07);
  const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine';
  o.frequency.setValueAtTime(180, t0); o.frequency.exponentialRampToValueAtTime(110, t0 + 0.25);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.06, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
  o.connect(g).connect(audioOut(ac)); o.start(t0); o.stop(t0 + 0.3);
}
// Roof cat of the City Court: a short purr that rises
export function catPurr(): void { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; for (let i = 0; i < 9; i++) tone(ac, t0 + i * 0.035, 'triangle', 330 + i * 22, 360 + i * 24, 0.05, 0.05); }
// Moon flower: its glass bell rings
export function glassRing(): void { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; tone(ac, t0, 'sine', 1568, 1560, 0.7, 0.06); tone(ac, t0, 'sine', 3140, 3130, 0.35, 0.02); }
// Prairie dog: a short double whistle
export function dogWhistle(): void { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; tone(ac, t0, 'sine', 2100, 3000, 0.09, 0.045); tone(ac, t0 + 0.1, 'sine', 2900, 2000, 0.12, 0.045); }
// Lake dragon: six rising bubbles
export function dragonBubbles(): void { const ac = audioCtx(); if (!ac) return; for (let i = 0; i < 6; i++) tone(ac, ac.currentTime + i * 0.11, 'sine', 240 + i * 50, 520 + i * 70, 0.08, 0.06); }
// Cuckoo: one call, when the bird is out of its door
export function cuckooCall(): void { const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime; tone(ac, t0 + 0.75, 'triangle', 784, 778, 0.24, 0.08); tone(ac, t0 + 1.07, 'triangle', 622, 617, 0.4, 0.08); }
