import type { GameMode } from '../config/rules';
import { QUIPS, quip } from '../data/quips';
import { t } from '../i18n';
import type { Side } from '../sim/types';
import type { SimEvent } from '../sim/events';
import type { ScoredAfk, ScoredDeparture } from './online-terminal';
import { pointReasonText } from './hud-text';
import { clearReason, clearZoom, showReason, showScoreFx, showZoom, type HudState } from './hud-state';
import { resetFaces, setFace, forceFace, clearFace, type FaceState } from './faces';

/** Point reaction length; legacy `t: 85`, shorter than the 100-frame point timer. */
const POINT_FACE_FRAMES = 85;

/**
 * Everything `handleSimEvents` may touch. The host (app wiring) supplies the browser-side functions;
 * `hud` is the live object the renderer reads and is mutated in place.
 */
export interface EffectSinks {
  hud: HudState;
  faces: [FaceState, FaceState];
  mode(): GameMode;
  rand(): number;
  blobColor(i: number): string;
  nameOf(i: number): string;
  /** Sound per event: audio/ decides pitch, length and waveform. */
  hitSound(idx: Side, smash: boolean): void;
  wallSound(): void;
  netSound(): void;
  /** Single whistle for a rally point that does not end a set. */
  pointSound(): void;
  /** Three-part final whistle: point that ends a set or the game (replaces pointSound, no double sound). */
  matchEndSound(): void;
  countdownSound(): void;
  serveSound(): void;
  buzz(ms: number | number[]): void;
  spawnParticles(x: number, y: number, color: string, n: number): void;
  sandSpray(x: number, n: number, big: boolean): void;
  /** A blob touched the ground at x: nearby gimmicks (sandcastle) react in the same tick. */
  landNear(x: number): void;
  /** A peer-agreed pause forfeiture: games/W/L, the reward streak and tier toasts, never a reward. */
  onOnlineForfeit?(winner: Side): void;
  /** A peer-agreed AFK end with a winner, handed out once per match (recorded by the profile service). */
  onOnlineAfk?(outcome: ScoredAfk): void;
  onOnlineDeparture?(outcome: ScoredDeparture): void;
  /** Protects the stored streak once a confirmed point exists; restores an uncounted end. */
  trackOnlineStreak?(): void;
  onGameOver(winner: Side): void;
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
      case 'jump': s.sandSpray(e.x, 8, false); setFace(s.faces, e.idx, 'jump', -1); break;
      case 'land': s.sandSpray(e.x, 16, true); s.landNear(e.x); clearFace(s.faces, e.idx, 'jump'); break;
      case 'hit': {
        const idx = e.idx;
        if (e.smash) { setFace(s.faces, idx, 'smash', 20); s.hitSound(idx, true); s.buzz(25); }
        else { s.hitSound(idx, false); s.buzz(12); }
        s.spawnParticles(e.x, e.y, s.blobColor(idx), e.smash ? 12 : 6);
        break;
      }
      case 'wall': s.wallSound(); break;
      case 'net': s.netSound(); break;
      case 'point': {
        const idx = e.winner, greedy = e.greedy;
        if (e.ends) s.matchEndSound(); else s.pointSound();
        forceFace(s.faces, idx, 'cheer', POINT_FACE_FRAMES); forceFace(s.faces, (1 - idx) as Side, 'lost', POINT_FACE_FRAMES);
        s.buzz(40);
        s.spawnParticles(e.x, e.y, '#fff', 14);
        showScoreFx(hud, idx);
        let list: readonly string[];
        if (s.mode() !== 'bot') list = greedy ? QUIPS.gift2p : QUIPS.player;
        else list = idx === 0 ? (greedy ? QUIPS.playerGift : QUIPS.player) : (greedy ? QUIPS.botGreedy : QUIPS.bot);
        showZoom(hud, quip(list, s.rand), s.blobColor(idx));
        showReason(hud, pointReasonText(e.reason, 1 - idx, s.mode(), s.nameOf));
        break;
      }
      case 'setEnd': {
        setFace(s.faces, e.winner, 'cheer', -1); setFace(s.faces, (1 - e.winner) as Side, 'lost', -1);
        const name = s.nameOf(e.winner).toUpperCase();
        showZoom(hud, t('hud.setWin', { name, n: e.setNumber }), s.blobColor(e.winner), true);
        hud.zoomFx!.setAnnouncement = { name, setNumber: e.setNumber };
        clearReason(hud); break;
      }
      case 'gameOver': setFace(s.faces, e.winner, 'cheer', -1); setFace(s.faces, (1 - e.winner) as Side, 'lost', -1); s.onGameOver(e.winner); break;
      case 'nextSet': resetFaces(s.faces); clearZoom(hud); s.onNextSet(); break;
      case 'countdownTick': showZoom(hud, String(e.n), '#ffffff'); s.countdownSound(); break;
      case 'serveStart': resetFaces(s.faces); showZoom(hud, t('hud.serve'), '#ffffff'); s.serveSound(); break;
      // Bot vs. Bot: Sim hat den Match-Zustand neu gestartet (restartMatch); der Host macht den Rest von newGame()
      case 'matchRestarted': resetFaces(s.faces); s.onMatchRestarted(); break;
      case 'tournamentDue': s.onTournamentDue(); break;
    }
  }
}
