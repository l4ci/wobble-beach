import { afterEach, expect, it } from 'vitest';
import { CUSTOM_CHOICES, type CustomRules } from '../../../src/config/rules';
import { getLang, LANGS, setLang } from '../../../src/i18n';
import { matchLengthLabel, presetSpeed, ruleChoice, rulePill, ruleText, ruleTitleKey } from '../../../src/ui/components/rule-names';

type Field = keyof typeof CUSTOM_CHOICES;
/** Per value, in English: [value, words of the setup, words of the pill, drawing of the setup, drawing of the pill]. */
type Row = readonly [number | boolean, string, string, string?, string?];

const initialLang = getLang();
afterEach(() => setLang(initialLang));

const all = (): [Field, number | boolean][] => (Object.keys(CUSTOM_CHOICES) as Field[]).flatMap(f => (CUSTOM_CHOICES[f] as readonly (number | boolean)[]).map(v => [f, v] as [Field, number | boolean]));
const row = (field: Field, value: number | boolean): Row => {
  const choice = ruleChoice(field, value as CustomRules[Field]), pill = rulePill(field, value as CustomRules[Field]);
  const cells: unknown[] = [value, choice.label, pill.label, choice.icon?.id, pill.icon?.id];
  while (cells.at(-1) === undefined) cells.pop();   // the table leaves out the drawings a value does not have
  return cells as unknown as Row;
};

const TABLE: { readonly [K in Field]: readonly Row[] } = {
  speed: [[0.75, 'Slow\u00a0(0.75×)', 'Speed: Slow\u00a0(0.75×)', 'achievement:turtle', 'achievement:turtle'], [1, 'Normal\u00a0(1×)', 'Speed: Normal\u00a0(1×)'], [1.25, 'Turbo\u00a0(1.25×)', 'Speed: Turbo\u00a0(1.25×)', 'achievement:bolt', 'achievement:bolt'], [1.5, 'Hyper\u00a0(1.5×)', 'Speed: Hyper\u00a0(1.5×)', 'rule:rocket', 'rule:rocket']],
  sets: [[1, '1 set', '1 set'], [3, 'Best of 3', 'Best of 3'], [5, 'Best of 5', 'Best of 5']],
  points: [[5, 'to 5', 'to 5'], [10, 'to 10', 'to 10'], [15, 'to 15', 'to 15'], [21, 'to 21', 'to 21'], [25, 'to 25', 'to 25']],
  deuce: [[true, 'Win by 2', 'with lead'], [false, 'Any', 'without lead']],
  gravity: [[1, 'Normal', 'Gravity: Normal'], [0.7, 'Moon', 'Gravity: Moon', 'achievement:moon', 'achievement:moon'], [1.4, 'Jupiter', 'Gravity: Jupiter', 'rule:planet', 'rule:planet']],
  ball: [[1, 'Normal', 'Ball size: Normal'], [1.6, 'Huge', 'Ball size: Huge', 'rule:basketball', 'rule:basketball'], [0.7, 'Mini', 'Ball size: Mini', 'achievement:deadball', 'achievement:deadball']],
  touches: [[1, '1', 'Touches 1'], [2, '2', 'Touches 2'], [3, '3', 'Touches 3'], [99, '∞', 'Touches ∞']],
  net: [[1, 'Normal', 'Net height ×1', undefined, 'rule:net'], [0.7, 'Low', 'Net height ×0.7', undefined, 'rule:net'], [1.3, 'High', 'Net height ×1.3', undefined, 'rule:net']],
  bounce: [[1, 'Normal', 'Bounce ×1', undefined, 'rule:bounce'], [0.8, 'Heavy', 'Bounce ×0.8', undefined, 'rule:bounce'], [1.2, 'Bouncy', 'Bounce ×1.2', undefined, 'rule:bounce']],
  blob: [[1, 'Normal', 'Wobble size ×1', undefined, 'rule:wobble'], [0.75, 'Small', 'Wobble size ×0.75', undefined, 'rule:wobble'], [1.35, 'Giant', 'Wobble size ×1.35', undefined, 'rule:wobble']],
  golden: [[false, 'Off', 'Golden point'], [true, 'On', 'Golden point']],
  time: [[0, 'Off', 'Time limit 0 s', undefined, 'achievement:clock'], [60, '60 s', 'Time limit 60 s', undefined, 'achievement:clock'], [90, '90 s', 'Time limit 90 s', undefined, 'achievement:clock'], [120, '120 s', 'Time limit 120 s', undefined, 'achievement:clock']],
  catchup: [[false, 'Off', 'Catch-up', undefined, 'rule:catchup'], [true, 'On', 'Catch-up', undefined, 'rule:catchup']],
  speedup: [[false, 'Off', 'Speed-up rally', undefined, 'rule:speedup'], [true, 'On', 'Speed-up rally', undefined, 'rule:speedup']],
  jump: [[1, 'Normal', 'Jump power ×1', undefined, 'rule:jump'], [0.75, 'Low', 'Jump power ×0.75', undefined, 'rule:jump'], [1.25, 'Moon jump', 'Jump power ×1.25', undefined, 'rule:jump']],
  arena: [[0, 'Beach', 'Beach'], [1, 'City', 'City'], [2, 'Stadium', 'Stadium'], [3, 'Jungle', 'Jungle'], [4, 'Snow Mountain', 'Snow Mountain'], [5, 'Canyon', 'Canyon'], [6, 'Lantern Lake', 'Lantern Lake'], [7, 'Moon Base', 'Moon Base'], [8, 'Coral Cove', 'Coral Cove'], [9, 'Random', 'Random']],
  daytime: [[0, 'Random', 'Random'], [1, 'Dawn', 'Dawn'], [2, 'Noon', 'Noon'], [3, 'Afternoon', 'Afternoon'], [4, 'Dusk', 'Dusk'], [5, 'Night', 'Night'], [6, 'Deep night', 'Deep night']],
};

it('names and draws every value of every rule', () => {
  setLang('en');
  expect(Object.keys(TABLE).sort()).toEqual(Object.keys(CUSTOM_CHOICES).sort());
  for (const field of Object.keys(TABLE) as Field[]) expect(TABLE[field], field).toEqual((CUSTOM_CHOICES[field] as readonly (number | boolean)[]).map(value => row(field, value)));
});

it.each(LANGS)('%s has its own words for every value, and drawings that exist', lang => {
  setLang(lang);
  const seen = new Set<string>();
  for (const [field, value] of all()) {
    const names = [ruleChoice(field, value as CustomRules[Field]), rulePill(field, value as CustomRules[Field])];
    for (const name of names) {
      expect(name.label, `${field} ${value}`).not.toMatch(/^$|(menu|online)\.|undefined|<svg/);
      if (name.icon) expect(name.icon.registry[name.icon.id], name.icon.id).toBeDefined();
    }
    // A value that falls back to another one's word (a new arena without a name reads "Random") shows here.
    const own = `${field}: ${names[0]!.label}`;
    expect(seen, own).not.toContain(own);
    seen.add(own);
    expect(ruleTitleKey(field)).toMatch(/^menu\.setup\./);
  }
});

it('leaves the factor out of the short name of a speed only', () => {
  setLang('en');
  expect(ruleChoice('speed', 1.5)).toMatchObject({ short: 'Hyper', label: 'Hyper\u00a0(1.5×)' });
  expect(ruleChoice('gravity', 0.7).short).toBe('Moon');
  expect(ruleText('gravity', 0.7)).toBe('Gravity: Moon');
});

it('words what the setup does not offer', () => {
  setLang('en');
  expect(ruleChoice('speed', 2).label).toBe('2×');
  expect(ruleText('gravity', 0.55)).toBe('Gravity: 0.55×');
  expect(rulePill('gravity', 0.55).label).toContain('0.55');
  expect(matchLengthLabel(7)).toContain('7');
  expect(presetSpeed(true).icon?.id).toBe('achievement:bolt');
  expect(presetSpeed(false).icon).toBeUndefined();
});
