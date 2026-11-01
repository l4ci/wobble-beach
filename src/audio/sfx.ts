import { audioCtx, noiseBurst, tone } from './context';

// Klick in den Sand: kurzes, dumpfes Knirschen
export function sandCrunch(): void {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  noiseBurst(ac, t0, 0.09, 900, 0.8, 0.12); noiseBurst(ac, t0 + 0.03, 0.12, 500, 1.2, 0.08);
}
// Klick ins Wasser: Plätschern – heller Spritzer + zwei kleine "Blubs"
export function splash(): void {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  for (const [dt, f] of [[0.0, 480], [0.09, 700], [0.17, 620]]) {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine';
    o.frequency.setValueAtTime(f, t0 + dt); o.frequency.exponentialRampToValueAtTime(f * 1.6, t0 + dt + 0.07);
    g.gain.setValueAtTime(0.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(0.09, t0 + dt + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.09);
    o.connect(g).connect(ac.destination); o.start(t0 + dt); o.stop(t0 + dt + 0.1);
  }
}
// Ballkontakt: dumpfer "Plopp" (Sinus mit Tonhöhenabfall) + kurzer Lederschlag (gefiltertes Rauschen)
export function thump(pitch: number): void {
  const ac = audioCtx(); if (!ac) return;
  const t0 = ac.currentTime;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(pitch, t0); o.frequency.exponentialRampToValueAtTime(pitch * 0.4, t0 + 0.12);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
  o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + 0.17);
  noiseBurst(ac, t0, 0.05, 1800, 0.8, 0.12);
}
// Sonne: kurzes, helles Glöckchen · Pfosten: hohles Metall-Klopfen
export function sunDing(): void {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  for (const [f, d] of [[1760, 0], [2217, 0.02]]) {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.12, t0 + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.5);
    o.connect(g).connect(ac.destination); o.start(t0 + d); o.stop(t0 + d + 0.55);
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
  o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + 0.15);
  noiseBurst(ac, t0, 0.04, 2500, 1.2, 0.1);
  // kurzes metallisches Nachklingen
  const o2 = ac.createOscillator(), g2 = ac.createGain(); o2.type = 'sine'; o2.frequency.value = 1320;
  g2.gain.setValueAtTime(0.0001, t0); g2.gain.exponentialRampToValueAtTime(0.05, t0 + 0.01); g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
  o2.connect(g2).connect(ac.destination); o2.start(t0); o2.stop(t0 + 0.36);
}
// Punkt: kleine Melodie (aufwärts für dich, abwärts für den Bot)
// Schiedsrichter-Pfiff (Erbsentrillerpfeife): zwei nahe Töne + schnelle Trillermodulation + Luftrauschen
export function refWhistle(ac: AudioContext, t0: number, dur: number, vol: number): void {
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02); g.gain.setValueAtTime(vol, t0 + dur - 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  const trill = ac.createGain(); trill.gain.value = 0.55;
  const lfo = ac.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 38;
  const lg = ac.createGain(); lg.gain.value = 0.45; lfo.connect(lg).connect(trill.gain); lfo.start(t0); lfo.stop(t0 + dur);
  for (const f of [2520, 2680]) { const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(trill); o.start(t0); o.stop(t0 + dur); }
  trill.connect(g).connect(ac.destination);
  noiseBurst(ac, t0, dur, 2600, 2.5, vol * 0.35);
}
// Spielende: Abpfiff – zweimal kurz, einmal lang (gleich für alle Modi)
export function jingle(): void {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  refWhistle(ac, t0, 0.16, 0.16); refWhistle(ac, t0 + 0.22, 0.16, 0.16); refWhistle(ac, t0 + 0.46, 0.75, 0.18);
}
// Wolke angetippt: weiches "Fwump"
export function cloudFwump(): void {
  const ac = audioCtx(); if (!ac) return; const t0 = ac.currentTime;
  noiseBurst(ac, t0, 0.25, 260, 0.7, 0.07);
  const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine';
  o.frequency.setValueAtTime(180, t0); o.frequency.exponentialRampToValueAtTime(110, t0 + 0.25);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.06, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
  o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + 0.3);
}
