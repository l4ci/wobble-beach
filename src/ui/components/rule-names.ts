/**
 * What every rule and every rule value is called, and which drawing it has (#3303): the setup menu, the rule pills, the pause
 * screen and the quest help only lay it out. A new value of `CUSTOM_CHOICES` needs a word here (compile error for the worded
 * fields) and a row in the table test.
 */
import { ARENAS } from '../../config/arenas';
import { CUSTOM_CHOICES, type CustomRules } from '../../config/rules';
import { DEUCE_MARGIN, TOUCHES_UNLIMITED } from '../../config/constants';
import { DAYTIMES } from '../../config/sky';
import { getLang, t, type TextKey } from '../../i18n';
import { registry } from '../../render/icons/rule-registry';
import type { ChipOption } from './chips';

type Field = keyof typeof CUSTOM_CHOICES;
type Drawing = NonNullable<ChipOption<unknown>['icon']>;

export interface RuleName { label: string; icon?: Drawing }
/** `short` leaves out what `label` adds to the bare name: the factor of a speed. */
export interface RuleChoiceName extends RuleName { short: string }

/** A drawing of the rule registry. Labels stay plain text. */
const drawing = (id?: Drawing['id']): { icon?: Drawing } => id ? { icon: { id, registry } } : {};
/** A factor as the setup shows it, with the decimal sign of the language: "1.5×", "1,5×". */
export const factorText = (factor: number): string => `${factor.toLocaleString(getLang())}×`;
const ruleValueText = (row: TextKey, value: string): string => t('menu.setup.ruleValue', { row: t(row), value });

interface Word { key: TextKey; icon?: Drawing['id'] }
/** One word per offered value. */
type Words<K extends Field> = Readonly<Record<Extract<(typeof CUSTOM_CHOICES)[K][number], number>, Word>>;

const SPEED: Words<'speed'> = {
  0.75: { key: 'menu.setup.speed.0', icon: 'achievement:turtle' }, 1: { key: 'menu.setup.speed.1' },
  1.25: { key: 'menu.setup.speed.2', icon: 'achievement:bolt' }, 1.5: { key: 'menu.setup.speed.3', icon: 'rule:rocket' },
};
const GRAVITY: Words<'gravity'> = {
  1: { key: 'menu.setup.gravity.normal' }, 0.7: { key: 'menu.setup.gravity.moon', icon: 'achievement:moon' },
  1.4: { key: 'menu.setup.gravity.jupiter', icon: 'rule:planet' },
};
const BALL: Words<'ball'> = {
  1: { key: 'menu.setup.ball.normal' }, 1.6: { key: 'menu.setup.ball.huge', icon: 'rule:basketball' },
  0.7: { key: 'menu.setup.ball.mini', icon: 'achievement:deadball' },
};
const NET: Words<'net'> = { 1: { key: 'menu.setup.net.normal' }, 0.7: { key: 'menu.setup.net.low' }, 1.3: { key: 'menu.setup.net.high' } };
const BOUNCE: Words<'bounce'> = { 1: { key: 'menu.setup.bounce.normal' }, 0.8: { key: 'menu.setup.bounce.heavy' }, 1.2: { key: 'menu.setup.bounce.bouncy' } };
const BLOB: Words<'blob'> = { 1: { key: 'menu.setup.wobble.normal' }, 0.75: { key: 'menu.setup.wobble.small' }, 1.35: { key: 'menu.setup.wobble.giant' } };
const JUMP: Words<'jump'> = { 1: { key: 'menu.setup.jump.normal' }, 0.75: { key: 'menu.setup.jump.low' }, 1.25: { key: 'menu.setup.jump.moon' } };

/** The word of value `v`; a number the setup does not offer reads as its factor. */
const worded = (words: Readonly<Record<number, Word>>) => (v: number): RuleName => {
  const word = words[v];
  return word ? { label: t(word.key), ...drawing(word.icon) } : { label: factorText(v) };
};

const SETS_KEYS = { 1: 'menu.setup.oneSet', 3: 'menu.setup.bo3', 5: 'menu.setup.bo5' } as const;
/** One set / best of `n` as words; a length outside the choices reads "Best of n". */
export const matchLengthLabel = (n: number): string => Object.hasOwn(SETS_KEYS, n) ? t(SETS_KEYS[n as keyof typeof SETS_KEYS]) : t('online.rule.bestOf', { n });
/** The match-length choices (1 set, best of 3, best of 5) as option buttons. */
export const setsChoices = (): { value: 1 | 3 | 5; label: string }[] => CUSTOM_CHOICES.sets.map(value => ({ value, label: matchLengthLabel(value) }));

const onOff = (on: boolean): RuleName => ({ label: t(on ? 'menu.setup.on' : 'menu.setup.off') });

interface Rule<V> {
  /** The name of the setup row. */
  title: TextKey;
  /** The value as its button in the setup reads. */
  choice(v: V): RuleName & { short?: string };
  /** The wording that stands alone, as on a pill; without it the pill reads as the choice does. */
  pill?(v: V, choice: RuleName): string;
  /** One drawing per rule, not per choice (#2822), where the pill's value stands in the words. */
  icon?: Drawing['id'];
}
/** A pill that names row and value, "Gravity: Moon" (#3280); a value that the setup does not offer has its own words. */
const rowAndValue = (row: TextKey, words: object, other: 'online.rule.gravity' | 'online.rule.ball') => (v: number, choice: RuleName): string =>
  Object.hasOwn(words, v) ? ruleValueText(row, choice.label) : t(other, { n: v });

const RULES: { readonly [K in Field]: Rule<CustomRules[K]> } = {
  speed: {
    title: 'menu.setup.speed',
    choice: v => {
      const { label, icon } = worded(SPEED)(v);
      return Object.hasOwn(SPEED, v) ? { label: `${label}\u00a0(${factorText(v)})`, short: label, icon } : { label };
    },
    pill: (_v, choice) => ruleValueText('menu.setup.speed', choice.label),
  },
  sets: { title: 'menu.setup.sets', choice: v => ({ label: matchLengthLabel(v) }) },
  points: { title: 'menu.setup.points', choice: n => ({ label: t('menu.setup.to', { n }) }) },
  deuce: {
    title: 'menu.setup.lead',
    choice: v => ({ label: v ? t('menu.setup.lead.margin', { n: DEUCE_MARGIN }) : t('menu.setup.lead.any') }),
    pill: v => t(v ? 'online.rule.leadOn' : 'online.rule.leadOff'),
  },
  gravity: { title: 'menu.setup.gravity', choice: worded(GRAVITY), pill: rowAndValue('menu.setup.gravity', GRAVITY, 'online.rule.gravity') },
  ball: { title: 'menu.setup.ballSize', choice: worded(BALL), pill: rowAndValue('menu.setup.ballSize', BALL, 'online.rule.ball') },
  touches: {
    title: 'menu.setup.touches',
    choice: v => ({ label: v >= TOUCHES_UNLIMITED ? '∞' : String(v) }),
    pill: (_v, choice) => t('online.rule.touches', { n: choice.label }),
  },
  net: { title: 'menu.setup.net', choice: worded(NET), pill: n => t('online.rule.net', { n }), icon: 'rule:net' },
  bounce: { title: 'menu.setup.bounce', choice: worded(BOUNCE), pill: n => t('online.rule.bounce', { n }), icon: 'rule:bounce' },
  blob: { title: 'menu.setup.wobble', choice: worded(BLOB), pill: n => t('online.rule.wobble', { n }), icon: 'rule:wobble' },
  golden: { title: 'menu.setup.golden', choice: onOff, pill: () => t('menu.setup.golden') },
  time: {
    title: 'menu.setup.time',
    choice: n => ({ label: n ? t('menu.setup.time.seconds', { n }) : t('menu.setup.off') }),
    pill: n => t('online.rule.time', { n }),
    icon: 'achievement:clock',
  },
  catchup: { title: 'menu.setup.catchup', choice: onOff, pill: () => t('menu.setup.catchup'), icon: 'rule:catchup' },
  speedup: { title: 'menu.setup.speedup', choice: onOff, pill: () => t('menu.setup.speedup'), icon: 'rule:speedup' },
  jump: { title: 'menu.setup.jump', choice: worded(JUMP), pill: n => t('online.rule.jump', { n }), icon: 'rule:jump' },
  arena: { title: 'menu.setup.arena', choice: v => ({ label: t(`menu.setup.arena.${ARENAS[v] ?? 'random'}`) }) },
  daytime: { title: 'menu.setup.daytime', choice: v => ({ label: v > 0 ? t(`menu.setup.daytime.${DAYTIMES[v - 1]}`) : t('menu.setup.arena.random') }) },
};
const ruleOf = <K extends Field>(field: K): Rule<CustomRules[K]> => RULES[field] as Rule<CustomRules[K]>;

/** The text key of the rule's setup row. */
export const ruleTitleKey = (field: Field): TextKey => RULES[field].title;

/** One value as its button in the setup reads. */
export function ruleChoice<K extends Field>(field: K, value: CustomRules[K]): RuleChoiceName {
  const choice = ruleOf(field).choice(value);
  return { ...choice, short: choice.short ?? choice.label };
}

/** One value as a pill, which stands without its row. */
export function rulePill<K extends Field>(field: K, value: CustomRules[K]): RuleName {
  const rule = ruleOf(field), choice = rule.choice(value);
  return { label: rule.pill ? rule.pill(value, choice) : choice.label, ...(choice.icon ? { icon: choice.icon } : drawing(rule.icon)) };
}

/** One rule as its setup row and choice, for a text outside the setup: "Gravity: Moon". */
export const ruleText = <K extends Field>(field: K, value: CustomRules[K]): string => ruleValueText(RULES[field].title, ruleChoice(field, value).label);

/** The speed of a Standard match, which the setup offers as Normal or Turbo. */
export const presetSpeed = (turbo: boolean): RuleName => turbo ? { label: t('menu.setup.speedTurbo'), ...drawing('achievement:bolt') } : { label: t('menu.setup.speedNormal') };
