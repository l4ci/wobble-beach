import type { deCareer } from '../lang/de/career';

const name = 'Name of a computer opponent on the career ladder (screen list, scoreboard, match summary). A character name with an optional title; translate only the title (Chef, Captain, Inspector), keep the name itself. Keep under 18 characters.';
const league = 'Heading of one of the four leagues of the career ladder: league number, colon, a plural noun for the players of that tier. Keep under 28 characters.';
const rule = 'Short rule line naming a special rule of a career boss match, shown on the career screen and at the match start. Keep under 28 characters.';

export const ctxCareer = {
  'career.opponent.sunny': name, 'career.opponent.remy': name + ' A cook (chef hat and apron).', 'career.opponent.bubbles': name, 'career.opponent.kai': name,
  'career.opponent.coral': name + ' A pirate captain.',
  'career.opponent.doc': name + ' A doctor; "Bounce" is a playful surname, keep it.', 'career.opponent.inspector': name + ' A detective; "Lob" is a volleyball shot used as a surname, keep it.',
  'career.opponent.blaze': name, 'career.opponent.ace': name, 'career.opponent.ragnar': name + ' A viking.',
  'career.opponent.hana': name, 'career.opponent.cleo': name, 'career.opponent.maximus': name, 'career.opponent.dash': name, 'career.opponent.takeshi': name,
  'career.opponent.rex': name, 'career.opponent.colt': name, 'career.opponent.percival': name + ' A knight; keep "Sir".', 'career.opponent.ashby': name + ' A gentleman; keep "Lord".',
  'career.opponent.goldie': name + ' The final boss, a volleyball champion.',
  'screens.career.title': 'Title of the career screen: a ladder of computer opponents beaten one after another. Keep under 20 characters.',
  'screens.career.league.rookie': league + ' Beginners.', 'screens.career.league.pro': league + ' Professionals.', 'screens.career.league.star': league + ' Stars.', 'screens.career.league.legend': league + ' Legends.',
  'screens.career.state.beaten': 'State of a career opponent the player has already beaten. Keep under 14 characters.',
  'screens.career.state.next': 'State of the career opponent the player can play now. Keep under 14 characters.',
  'screens.career.state.locked': 'State of a career opponent not yet open (beat the ones before first). Keep under 14 characters.',
  'screens.career.boss': 'Label marking the last, stronger opponent of a league. Keep under 10 characters.',
  'screens.career.play': 'Button: start the match against the next career opponent. Keep under 14 characters.',
  'screens.career.replay': 'Button: play an already beaten career opponent again (pays only the normal match reward). Keep under 14 characters.',
  'screens.career.firstWin': 'Reward line of a career opponent: gold paid once for the first win. {n} is a number. Keep under 32 characters.',
  'screens.career.complete': 'Closing line once all 20 career opponents are beaten. Keep under 80 characters.',
  'screens.career.noProfile': 'Hint on the career screen without a player profile: progress is kept per profile. Keep under 60 characters.',
  'screens.career.entryNext': 'Second line of the career tile on the play screen, under "Career": names the opponent to play now ({name}). Short; the tile is about 90 px wide on a phone.',
  'screens.career.entryDone': 'Second line of the career tile on the play screen once every opponent is beaten. Keep under 12 characters.',
  'screens.career.rule.sets': rule + ' Match format: the first to win the majority of {n} sets (best of 3).',
  'screens.career.rule.points': rule + ' A set is played to {n} points.',
  'screens.career.rule.net': rule + ' The net is higher than normal.',
  'screens.career.rule.catchup': rule + ' The player in the lead moves slower (same term as the custom rule "Catch-up").',
  'screens.career.rule.speedup': rule + ' Every touch of a rally speeds the ball up (same term as the custom rule "Speed-up rally").',
  'screens.career.rule.speed': rule + ' Game speed multiplier; {value} is a number like 1.25, the times sign stays.',
  'screens.career.rule.jump': rule + ' Jump power multiplier; {value} is a number like 1.25, the times sign stays.',
  'screens.go.careerGold': 'Line in the match summary: the extra gold paid once for the first win over this career opponent. {name} is the opponent, {n} a number. Keep under 48 characters.',
} satisfies Record<keyof typeof deCareer, string>;
