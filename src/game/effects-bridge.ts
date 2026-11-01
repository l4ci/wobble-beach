import type { GameMode } from '../config/rules';
import { QUIPS, quip } from '../data/quips';
import type { HudState } from '../render/hud';
import type { MatchStats, Side } from '../sim/types';
import type { SimEvent } from '../sim/events';

/**
 * Everything `handleSimEvents` may touch. The host (app wiring) supplies the browser-side functions;
 * `hud` is the live object the renderer reads and is mutated in place.
 */
export interface EffectSinks {
  hud: HudState;
  mode(): GameMode;
  rand(): number;
  blobColor(i: number): string;
  nameOf(i: number): string;
  thump(freq: number): void;
  jingle(): void;
  beep(freq: number, dur?: number, type?: OscillatorType, vol?: number): void;
  audioCtx(): AudioContext | null;
  noiseBurst(ac: AudioContext, t0: number, dur: number, freq: number, q: number, vol: number): void;
  buzz(ms: number | number[]): void;
  spawnParticles(x: number, y: number, color: string, n: number): void;
  sandSpray(x: number, n: number, big: boolean): void;
  onGameOver(winner: Side, stats: MatchStats): void;
  /** After `hud.zoomFx = null`: the host picks the next ball style. */
  onNextSet(): void;
  onMatchRestarted(): void;
  onTournamentDue(): void;
}

// Seiteneffekte eines Sim-Ticks, in der Reihenfolge, in der die Simulation sie ausgelöst hat
export function handleSimEvents(events: readonly SimEvent[], s: EffectSinks): void {
  const hud = s.hud;
  for (const e of events) {
    switch (e.kind) {
      case 'jump': s.sandSpray(e.x, 8, false); break;
      case 'land': s.sandSpray(e.x, 16, true); break;
      case 'hit': {
        const idx = e.idx;
        if (e.smash) { s.thump(idx === 0 ? 200 : 170); const ac = s.audioCtx(); if (ac) s.noiseBurst(ac, ac.currentTime, 0.09, 900, 0.6, 0.22); s.buzz(25); }
        else { s.thump(idx === 0 ? 240 : 200); s.buzz(12); }
        s.spawnParticles(e.x, e.y, s.blobColor(idx), e.smash ? 12 : 6);
        break;
      }
      case 'wall': s.beep(220, 0.04, 'sine'); break;
      case 'net': s.beep(300, 0.05, 'sine'); break;
      case 'point': {
        const idx = e.winner, greedy = e.greedy;
        s.jingle();
        s.buzz(40);
        s.spawnParticles(e.x, e.y, '#fff', 14);
        hud.scoreFx = { idx, t: 22 };
        let list: readonly string[];
        if (s.mode() !== 'bot') list = greedy ? QUIPS.gift2p : QUIPS.player;
        else list = idx === 0 ? (greedy ? QUIPS.playerGift : QUIPS.player) : (greedy ? QUIPS.botGreedy : QUIPS.bot);
        hud.zoomFx = { text: quip(list, s.rand), color: s.blobColor(idx), t: 0 };
        hud.reason = e.reason; hud.reasonTimer = 110;
        break;
      }
      case 'setEnd': hud.zoomFx = { text: 'SATZ FÜR\n' + s.nameOf(e.winner).toUpperCase() + '!', color: s.blobColor(e.winner), t: 0, hold: true }; hud.reason = ''; hud.reasonTimer = 0; break;
      case 'gameOver': s.onGameOver(e.winner, e.stats); break;
      case 'nextSet': hud.zoomFx = null; s.onNextSet(); break;
      case 'countdownTick': hud.zoomFx = { text: String(e.n), color: '#ffffff', t: 0 }; s.beep(660, 0.08, 'triangle', 0.1); break;
      case 'serveStart': hud.zoomFx = { text: 'LOS GEHT\'S!', color: '#ffffff', t: 0 }; s.beep(990, 0.18, 'triangle', 0.12); break;
      // Bot vs. Bot: Sim hat den Match-Zustand neu gestartet (restartMatch); der Host macht den Rest von newGame()
      case 'matchRestarted': s.onMatchRestarted(); break;
      case 'tournamentDue': s.onTournamentDue(); break;
    }
  }
}
