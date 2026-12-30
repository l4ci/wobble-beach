import type { deCareer } from '../lang/de/career';

const name = 'Name of a computer opponent on the career ladder (screen list, scoreboard, match summary). A character name with an optional title; translate only the title (Chef, Captain, Inspector), keep the name itself. Keep under 18 characters.';

export const ctxCareer = {
  'career.opponent.sunny': name, 'career.opponent.remy': name + ' A cook (chef hat and apron).', 'career.opponent.bubbles': name, 'career.opponent.kai': name,
  'career.opponent.coral': name + ' A pirate captain.',
  'career.opponent.doc': name + ' A doctor; "Bounce" is a playful surname, keep it.', 'career.opponent.inspector': name + ' A detective; "Lob" is a volleyball shot used as a surname, keep it.',
  'career.opponent.blaze': name, 'career.opponent.ace': name, 'career.opponent.ragnar': name + ' A viking.',
  'career.opponent.hana': name, 'career.opponent.cleo': name, 'career.opponent.maximus': name, 'career.opponent.dash': name, 'career.opponent.takeshi': name,
  'career.opponent.rex': name, 'career.opponent.colt': name, 'career.opponent.percival': name + ' A knight; keep "Sir".', 'career.opponent.ashby': name + ' A gentleman; keep "Lord".',
  'career.opponent.goldie': name + ' The final boss, a volleyball champion.',
  'screens.career.title': 'Title of the career screen: a ladder of computer opponents beaten one after another. Keep under 20 characters.',
  'screens.career.entryNext': 'Names the opponent to play now ({name}). Shown on the career board of the desktop signpost, and read out with the career tile of the play panel, whose tag shows only the name. Short.',
  'screens.career.entryDone': 'Tag on the career tile of the play panel, and line on the career board of the desktop signpost, once every opponent is beaten. Keep under 12 characters.',
  'screens.go.careerGold': 'Line in the match summary: the extra gold paid once for the first win over this career opponent. {name} is the opponent, {n} a number. Keep under 48 characters.',
} satisfies Record<keyof typeof deCareer, string>;
