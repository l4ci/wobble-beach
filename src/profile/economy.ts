import type { GameMode } from '../config/rules';
import { BOT_FACTOR, GOLD_PER_WIN, GOLD_TOURNAMENT_WIN, LEVEL_STEP, XP_PER_GAME, XP_PER_POINT, XP_PER_SMASH, XP_WIN_BONUS } from '../data/economy';
import { podium } from '../tournament/bracket';
import type { Tournament } from '../tournament/model';
import type { ProfileStats } from '../storage/types';

export interface Award { gold: number; xp: number }

export interface GameResult {
  winner: 0 | 1;
  /** Seite, deren Gutschrift berechnet wird. */
  side: 0 | 1;
  score: [number, number];
  smashes: [number, number];
  mode: GameMode;
  /** Index in `DIFF`; zählt nur im Bot-Modus. */
  botLevel: number;
}

const NONE: Award = { gold: 0, xp: 0 };

/** Gold und XP einer Seite für ein beendetes Spiel. Bot-vs-Bot zahlt nichts. */
export function awardFor(r: GameResult): Award {
  if (r.mode === 'bots') return { ...NONE };
  const f = r.mode === 'bot' ? (BOT_FACTOR[r.botLevel] ?? 1) : 1, won = r.winner === r.side;
  const xp = r.score[r.side] * XP_PER_POINT + r.smashes[r.side] * XP_PER_SMASH + XP_PER_GAME + (won ? XP_WIN_BONUS : 0);
  return { gold: Math.round(won ? GOLD_PER_WIN * f : 0), xp: Math.round(xp * f) };
}

/** Gutschriften beider Seiten; `null` für eine Seite ohne Profil. */
export function gameAwards(r: Omit<GameResult, 'side'>, hasProfile: readonly [boolean, boolean]): [Award | null, Award | null] {
  return [0, 1].map(i => hasProfile[i] ? awardFor({ ...r, side: i as 0 | 1 }) : null) as [Award | null, Award | null];
}

export function tournamentAward(place: number): Award { return place === 1 ? { gold: GOLD_TOURNAMENT_WIN, xp: 0 } : { ...NONE }; }

/** Gutschrift je Turnierteilnehmer (Index = `tour.players`); nichts, solange das Turnier läuft. */
export function tournamentAwards(tour: Tournament): Award[] {
  const first = tour.stage === 'done' ? podium(tour).first : null;
  return tour.players.map((_, i) => tournamentAward(first === i ? 1 : 0));
}

export function applyAward(st: ProfileStats, a: Award): void { st.gold += a.gold; st.xp += a.xp; }

/** XP, ab denen `level` beginnt. */
export function thresholdFor(level: number): number { return LEVEL_STEP * (level - 1) ** 2; }
/** Größtes Level, dessen Schwelle ≤ xp ist. Abgeleitet, nie gespeichert. */
export function levelFor(xp: number): number {
  let l = Math.floor(Math.sqrt(Math.max(0, xp) / LEVEL_STEP)) + 1;
  while (thresholdFor(l + 1) <= xp) l++;
  while (l > 1 && thresholdFor(l) > xp) l--;
  return l;
}

/** Anzeigewerte eines Spiels für das Game-Over-Overlay (Profilseite mit Award). */
export interface GameAwardView { name: string; xp: number; gold: number; xpBefore: number; xpAfter: number }

export interface LevelProgress { level: number; into: number; span: number; left: number }
export interface LevelSegment { level: number; from: number; to: number }

/** Fortschritt zum nächsten Level: `into` XP seit Levelbeginn, `span` Länge des Levels, `left` Rest. */
export function levelProgress(xp: number): LevelProgress {
  const level = levelFor(xp), start = thresholdFor(level), span = thresholdFor(level + 1) - start, into = Math.max(0, xp) - start;
  return { level, into, span, left: span - into };
}

/** Balkenabschnitte eines XP-Zuwachses (Bruchteile 0..1): ein Eintrag je durchlaufenem Level, auch bei Sprüngen über mehrere. */
export function levelSegments(xpBefore: number, xpAfter: number): LevelSegment[] {
  const a = levelProgress(xpBefore), b = levelFor(xpAfter), out: LevelSegment[] = [];
  for (let l = a.level; l <= b; l++) {
    const start = thresholdFor(l), span = thresholdFor(l + 1) - start;
    out.push({ level: l, from: l === a.level ? a.into / span : 0, to: l === b ? (xpAfter - start) / span : 1 });
  }
  return out;
}

/** Neues Level, wenn der XP-Zuwachs eine Schwelle überschritten hat, sonst null (ein Sprung über mehrere Stufen meldet nur das Endlevel). */
export function levelUp(xpBefore: number, xpAfter: number): number | null {
  const after = levelFor(xpAfter);
  return after > levelFor(xpBefore) ? after : null;
}
