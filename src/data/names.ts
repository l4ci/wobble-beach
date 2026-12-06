import { PLAYER_NAME_MAX } from '@wobble/shared/protocol';
import { tList } from '../i18n';

// ---------- Random, nerdy player names ----------
// Lists per language in the dictionary (equal lengths so the same Rng sequence draws the same slots). Read them only when drawing.
export function randomName(rand: () => number): string {
  const pick = (a: readonly string[]) => a[Math.floor(rand() * a.length)];
  const ADJ = tList('name.adj'), NOUN = tList('name.noun'), TITLE = tList('name.title'), FIXED = tList('name.fixed');
  const r = rand();
  let n: string;
  if (r < 0.4) { const a = pick(ADJ); n = a.endsWith('-') ? a + pick(NOUN) : a + ' ' + pick(NOUN); }
  else if (r < 0.7) n = pick(TITLE) + ' ' + pick(NOUN);
  else if (r < 0.88) n = pick(FIXED);
  else n = pick(NOUN) + pick([' 42', ' 1337', ' 3000', ' 404', ' 2.0', ' Jr.', ' XXL']);
  return n.slice(0, PLAYER_NAME_MAX);
}
