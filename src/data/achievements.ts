export interface ProfileStats {
  games: number; wins: number; losses: number; points: number; pointsAgainst: number;
  touches: number; smashes: number; faults: number; longestRally: number;
  botWins: [number, number, number];
  tournaments: number; tournamentWins: number; seconds: number; bestStreak: number; streak: number;
  shutouts: number; comebacks: number; turboWins: number; bo3Wins: number; cleanWins: number; maxSmashGame: number;
  /** Geheimerfolg-Zähler, Schlüssel = Erfolgs-ID (sun, turtle, fish, ...). */
  secret: Record<string, number>;
}

export function newProfileStats(): ProfileStats {
  return { games: 0, wins: 0, losses: 0, points: 0, pointsAgainst: 0, touches: 0, smashes: 0, faults: 0, longestRally: 0, botWins: [0, 0, 0], tournaments: 0, tournamentWins: 0, seconds: 0, bestStreak: 0, streak: 0, shutouts: 0, comebacks: 0, turboWins: 0, bo3Wins: 0, cleanWins: 0, maxSmashGame: 0, secret: {} };
}

export function fmtTime(sec: number): string { const m = Math.floor(sec / 60), h = Math.floor(m / 60); return h ? `${h} h ${m % 60} min` : `${m} min`; }

// Field names `ic`/`name` kept from legacy so call sites stay untouched.
export interface AchievementDef {
  id: string; ic: string; name: string; hidden?: boolean;
  tiers: [number, string][];
  val(st: ProfileStats): number;
  fmt?: (v: number) => string;
}


// Erfolge mit Stufen: jede Stufe hat Schwelle und Titel; der Fortschritt zur nächsten Stufe wird angezeigt
export const ACH: readonly AchievementDef[] = [
  { id: 'games', ic: '🏖', name: 'Spiele', val: (st) => st.games, tiers: [[10, 'Warmgespielt'], [50, 'Stammgast'], [200, 'Strandläufer'], [1000, 'Sandlegende']] },
  { id: 'wins', ic: '🏅', name: 'Siege', val: (st) => st.wins, tiers: [[1, 'Erster Sieg'], [20, 'Siegertyp'], [100, 'Dominator'], [500, 'Strandkönig']] },
  { id: 'points', ic: '🎯', name: 'Punkte', val: (st) => st.points, tiers: [[100, 'Punktesammler'], [1000, 'Punktemaschine'], [5000, 'Punktelawine']] },
  { id: 'touches', ic: '🖐', name: 'Ballkontakte', val: (st) => st.touches, tiers: [[100, 'Fingerspitzengefühl'], [1000, 'Tausendsassa'], [10000, 'Ballmagnet'], [50000, 'Ballflüsterer']] },
  { id: 'smashes', ic: '💥', name: 'Schmetterbälle', val: (st) => st.smashes, tiers: [[25, 'Hammerhand'], [100, 'Vorschlaghammer'], [500, 'Presslufthammer'], [2000, 'Thor']] },
  { id: 'smashgame', ic: '🌋', name: 'Schmetterbälle in einem Spiel', val: (st) => st.maxSmashGame, tiers: [[5, 'Heißer Tag'], [10, 'Gewitter'], [20, 'Vulkan']] },
  { id: 'rally', ic: '🏐', name: 'Längster Ballwechsel', val: (st) => st.longestRally, tiers: [[10, 'Ausdauernd'], [20, 'Marathon'], [30, 'Ultramarathon'], [50, 'Unendlich']] },
  { id: 'streak', ic: '🔥', name: 'Siege in Folge', val: (st) => st.bestStreak, tiers: [[3, 'Lauf'], [5, 'Heiße Serie'], [10, 'Unaufhaltsam'], [20, 'Unsterblich']] },
  { id: 'bothard', ic: '🤖', name: 'Siege gegen schweren Bot', val: (st) => st.botWins[2], tiers: [[1, 'Bot-Bezwinger'], [10, 'Bot-Schreck'], [50, 'Bot-Flüsterer']] },
  { id: 'shutouts', ic: '🧹', name: 'Zu-null-Siege', val: (st) => st.shutouts, tiers: [[1, 'Zu null'], [5, 'Mauer'], [25, 'Festung']] },
  { id: 'comebacks', ic: '🔄', name: 'Comebacks (5 Punkte aufgeholt)', val: (st) => st.comebacks, tiers: [[1, 'Comeback'], [5, 'Stehaufmännchen'], [20, 'Nie aufgeben']] },
  { id: 'turbo', ic: '⚡', name: 'Turbo-Siege', val: (st) => st.turboWins, tiers: [[1, 'Turbo-Sieger'], [10, 'Blitz'], [50, 'Lichtgeschwindigkeit']] },
  { id: 'bo3', ic: '🥇', name: 'Best-of-3-Siege', val: (st) => st.bo3Wins, tiers: [[1, 'Satzkönig'], [10, 'Satzkaiser'], [50, 'Satzgott']] },
  { id: 'clean', ic: '🧊', name: 'Siege ohne Vierfach-Fehler', val: (st) => st.cleanWins, tiers: [[1, 'Kühler Kopf'], [25, 'Eiskalt'], [100, 'Absolute Null']] },
  { id: 'tours', ic: '🏆', name: 'Turniersiege', val: (st) => st.tournamentWins, tiers: [[1, 'Turniersieger'], [5, 'Seriensieger'], [20, 'Dynastie']] },
  // Versteckte Erfolge: erscheinen erst nach dem Freischalten
  { id: 'sun', hidden: true, ic: '🕶', name: 'Zehnmal in die Sonne geklickt', val: (st) => (st.secret || {}).sun || 0, tiers: [[10, 'Sonnenbrand']] },
  { id: 'turtle', hidden: true, ic: '🐢', name: 'Die Schildkröte angetippt', val: (st) => (st.secret || {}).turtle || 0, tiers: [[1, 'Langsam, aber stetig']] },
  { id: 'fish', hidden: true, ic: '🐟', name: 'Den springenden Fisch angetippt', val: (st) => (st.secret || {}).fish || 0, tiers: [[1, 'Petri Heil']] },
  { id: 'post', hidden: true, ic: '🪵', name: 'Fünfmal gegen den Pfosten geklopft', val: (st) => (st.secret || {}).post || 0, tiers: [[5, 'Klopf, klopf']] },
  { id: 'deadball', hidden: true, ic: '🫧', name: 'Den ausrollenden Ball angetippt', val: (st) => (st.secret || {}).deadball || 0, tiers: [[1, 'Rollt noch']] },
  { id: 'owl', hidden: true, ic: '🦉', name: 'Zwischen 0 und 5 Uhr gespielt', val: (st) => (st.secret || {}).owl || 0, tiers: [[1, 'Nachteule']] },
  { id: 'zero', hidden: true, ic: '🫠', name: 'Ein Spiel zu null verloren', val: (st) => (st.secret || {}).zero || 0, tiers: [[1, 'Charakterbildung']] },
  { id: 'credits', hidden: true, ic: '🎬', name: 'Die Credits gelesen', val: (st) => (st.secret || {}).credits || 0, tiers: [[1, 'Abspann-Gucker']] },
  { id: 'time', ic: '⏱', name: 'Spielzeit', val: (st) => st.seconds, tiers: [[3600, 'Eine Stunde Sand'], [5 * 3600, 'Strandurlaub'], [24 * 3600, 'Ein ganzer Tag']], fmt: fmtTime },
];
