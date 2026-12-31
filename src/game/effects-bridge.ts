import type { GameMode } from '../config/rules';
import { DEFAULT_MAX_TOUCHES } from '../config/constants';
import { QUIPS, quip, touchQuips } from '../data/quips';
import { t } from '../i18n';
import type { Side } from '../sim/types';
import type { SimEvent } from '../sim/events';
import type { OnlineEvent } from './online-terminal';
import { pointReasonText } from './hud-text';
import { clearReason, clearZoom, queueZoom, showReason, showScoreFx, showTimedZoom, showZoom, type HudState } from './hud-state';
import { POINT_PAUSE_TICKS } from '../sim/rules';
import { resetFaces, setFace, setSideFace, forceFace, clearFace, type Faces } from './faces';

/** Point reaction length; legacy `t: 85`, shorter than the 100-frame point timer. */
const POINT_FACE_FRAMES = 85;
/** Ticks of MATCHPOINT at the end of the point pause (#2685); the call-out and the reason get the ticks before it. */
const MATCH_POINT_TICKS = 50;
/** Ticks of MATCHPOINT in place of the serve text (golden point): the length of the first serve (`stepMatch`). */
const MATCH_POINT_SERVE_TICKS = 45;
/** MATCHPOINT zoom (#2527), in the announcement yellow apart from the white serve and countdown texts. */
export const matchPointZoom = (): { text: string; color: string } => ({ text: t('hud.matchPoint'), color: '#ffd21f' });

/**
 * Everything `handleSimEvents` may touch. The host (app wiring) supplies the browser-side functions;
 * `hud` is the live object the renderer reads and is mutated in place.
 */
export interface EffectSinks {
  /** Confirmed contact only; app samples the post-tick match without modifying the wire events. */
  onBallContact?(event: Extract<SimEvent, { kind: 'hit' | 'wall' | 'net' | 'point' }>): void;
  hud: HudState;
  /** Per side, or per place in a team match (#3000). */
  faces: Faces;
  mode(): GameMode;
  rand(): number;
  /** The one person this match is shown to lost to `winner` (#2887). False for two people on one device, bots only and a viewer without a side. */
  lost(winner: Side): boolean;
  /** The touch limit of `side`. Absent: the standard limit. */
  maxTouches?(side: Side): number;
  blobColor(i: number): string;
  nameOf(i: number): string;
  /** The post-tick match leaves a side one point from winning the match (#2527, `matchPointSides`). Absent: never. */
  matchPoint?(): boolean;
  /** Sound per event: audio/ decides pitch, length and waveform. */
  hitSound(idx: Side, smash: boolean, speed?: number): void;
  wallSound(): void;
  netSound(): void;
  jumpSound(idx: Side): void;
  landSound(idx: Side): void;
  /** The ball lands in the sand (a point by ground contact). */
  sandSound(): void;
  /** A rally point that does not end a set. */
  pointSound(winner: Side): void;
  /** A point that ends a set or the game (replaces pointSound, no double sound). */
  matchEndSound(winner: Side, ends: 'set' | 'game'): void;
  /** MATCHPOINT appears: in the pause after a point, or with the first serve. Absent: nobody reacts. */
  matchPointSound?(): void;
  /** `n` is the number on screen. */
  countdownSound(n: number): void;
  serveSound(): void;
  buzz(ms: number | number[]): void;
  spawnParticles(x: number, y: number, color: string, n: number): void;
  sandSpray(x: number, n: number, big: boolean): void;
  /** A blob touched the ground at x: nearby gimmicks (sandcastle) react in the same tick. */
  landNear(x: number): void;
  /**
   * The online end that the rewards settle, handed out once per match: a peer-agreed pause forfeit (games/W/L, the reward
   * streak and tier toasts, never a reward), a scored AFK end or a counted departure. A played finish ends through `onGameOver`.
   */
  onMatchEnd?(e: OnlineEvent): void;
  /** Protects the stored streak once a confirmed point exists; restores an uncounted end. */
  trackOnlineStreak?(): void;
  onGameOver(winner: Side): void;
  /** After `hud.zoomFx = null`: the host picks the next ball style. */
  onNextSet(): void;
  onMatchRestarted(): void;
  onTournamentDue(): void;
}

// side effects of a sim tick, in the order the simulation raised them
export function handleSimEvents(events: readonly SimEvent[], s: EffectSinks): void {
  const hud = s.hud;
  for (const e of events) {
    if (e.kind === 'hit' || e.kind === 'wall' || e.kind === 'net' || e.kind === 'point') s.onBallContact?.(e);
    switch (e.kind) {
      case 'jump': s.jumpSound(e.idx); s.sandSpray(e.x, 8, false); setFace(s.faces, e.place ?? e.idx, 'jump', -1); break;
      case 'land': s.landSound(e.idx); s.sandSpray(e.x, 16, true); s.landNear(e.x); clearFace(s.faces, e.place ?? e.idx, 'jump'); break;
      case 'hit': {
        const idx = e.idx, place = e.place ?? idx;
        if (e.smash) { setFace(s.faces, place, 'smash', 20); s.hitSound(idx, true); s.buzz(25); }
        else { s.hitSound(idx, false); s.buzz(12); }
        s.spawnParticles(e.x, e.y, s.blobColor(place), e.smash ? 12 : 6);
        break;
      }
      case 'move': {   // playtest moves (#2982): existing sounds and particles
        const { idx, x, y } = e, place = e.place ?? idx;
        if (e.move === 'swing') { s.jumpSound(idx); s.spawnParticles(x, y - 70, '#ffffff', 5); }
        else if (e.move === 'spike') s.spawnParticles(x, y, '#ffd21f', 18);
        else if (e.move === 'weak') s.spawnParticles(x, y, '#9aa3b5', 5);
        else if (e.move === 'dive') { s.landSound(idx); s.sandSpray(x, 18, true); setFace(s.faces, place, 'smash', 20); }
        else if (e.move === 'slide') s.sandSpray(x, 5, false);
        else if (e.move === 'down') setFace(s.faces, place, 'lost', 30);
        else if (e.move === 'save') s.spawnParticles(x, y, '#ffd21f', 8);
        break;
      }
      case 'wall': s.wallSound(); break;
      case 'net': s.netSound(); break;
      case 'point': {
        const idx = e.winner, greedy = e.greedy;
        if (e.reason === 'ground') s.sandSound();
        if (e.ends) s.matchEndSound(idx, e.ends); else s.pointSound(idx);
        forceFace(s.faces, idx, 'cheer', POINT_FACE_FRAMES); forceFace(s.faces, (1 - idx) as Side, 'lost', POINT_FACE_FRAMES);
        s.buzz(40);
        s.spawnParticles(e.x, e.y, '#fff', 14);
        showScoreFx(hud, idx);
        // Only the gift against a bot has its own texts: they name the bot.
        const lost = s.lost(idx), gift = s.mode() === 'bot' ? 'playerGift' : 'gift2p';
        const limit = s.maxTouches?.((1 - idx) as Side) ?? DEFAULT_MAX_TOUCHES;
        const list = greedy ? touchQuips(lost ? 'botGreedy' : gift, limit) : lost ? QUIPS.bot : QUIPS.player;
        const callout = quip(list, s.rand), reason = pointReasonText(e.reason, 1 - idx, s.mode(), s.nameOf, limit);
        if (!e.ends && s.matchPoint?.()) {
          // #2685: both texts share the point pause, one after the other, and the court is free when the serve starts.
          const z = matchPointZoom(), before = POINT_PAUSE_TICKS - MATCH_POINT_TICKS;
          showTimedZoom(hud, callout, s.blobColor(idx), before); showReason(hud, reason, before);
          queueZoom(hud, z.text, z.color, before, MATCH_POINT_TICKS);
        } else { showZoom(hud, callout, s.blobColor(idx)); showReason(hud, reason); }
        break;
      }
      case 'setEnd': {
        setSideFace(s.faces, e.winner, 'cheer', -1); setSideFace(s.faces, (1 - e.winner) as Side, 'lost', -1);
        const name = s.nameOf(e.winner).toUpperCase();
        showZoom(hud, t('hud.setWin', { name, n: e.setNumber }), s.blobColor(e.winner), true);
        hud.zoomFx!.setAnnouncement = { name, setNumber: e.setNumber };
        clearReason(hud); break;
      }
      case 'gameOver': setSideFace(s.faces, e.winner, 'cheer', -1); setSideFace(s.faces, (1 - e.winner) as Side, 'lost', -1); s.onGameOver(e.winner); break;
      case 'nextSet': resetFaces(s.faces); clearZoom(hud); s.onNextSet(); break;
      case 'countdownTick': showZoom(hud, String(e.n), '#ffffff'); s.countdownSound(e.n); break;
      case 'serveStart': {
        resetFaces(s.faces);
        // On a match point MATCHPOINT takes the place of the pre-serve text (#2527), for the serve only (#2685).
        if (s.matchPoint?.()) { const z = matchPointZoom(); showTimedZoom(hud, z.text, z.color, MATCH_POINT_SERVE_TICKS); s.matchPointSound?.(); }
        else showZoom(hud, t('hud.serve'), '#ffffff');
        s.serveSound(); break;
      }
      // Bot vs. Bot: the sim restarted the match state (restartMatch); the host does the rest of newGame()
      case 'matchRestarted': resetFaces(s.faces); s.onMatchRestarted(); break;
      case 'tournamentDue': s.onTournamentDue(); break;
    }
  }
}
