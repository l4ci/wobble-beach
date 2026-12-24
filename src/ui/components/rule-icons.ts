import { t, type TextKey } from '../../i18n';
import { registry } from '../../render/icons/rule-registry';
import type { ChipOption } from './chips';

/** Drawing metadata is code-owned; translated labels always remain plain text. */
const RULE_ICONS = {
  'menu.setup.custom': 'rule:custom',
  'menu.setup.speed.0': 'achievement:turtle',
  'menu.setup.speed.2': 'achievement:bolt',
  'menu.setup.speed.3': 'rule:rocket',
  'menu.setup.speedTurbo': 'achievement:bolt',
  'menu.setup.gravity.moon': 'achievement:moon',
  'menu.setup.gravity.jupiter': 'rule:planet',
  'menu.setup.ball.huge': 'rule:basketball',
  'menu.setup.ball.mini': 'achievement:deadball',
  // One drawing per rule, not per choice (#2822): its value stands in the label.
  'menu.setup.net': 'rule:net',
  'menu.setup.bounce': 'rule:bounce',
  'menu.setup.wobble': 'rule:wobble',
  'menu.setup.time': 'achievement:clock',
  'menu.setup.catchup': 'rule:catchup',
  'menu.setup.speedup': 'rule:speedup',
  'menu.setup.jump': 'rule:jump',
} as const;

const SETS_KEYS = { 1: 'menu.setup.oneSet', 3: 'menu.setup.bo3', 5: 'menu.setup.bo5' } as const;

/** The match-length choices (1 set, best of 3, best of 5) as option buttons. */
export const setsChoices = (): { value: 1 | 3 | 5; label: string }[] => ([1, 3, 5] as const).map(value => ({ value, label: t(SETS_KEYS[value]) }));

/** One set / best of `n` as words; a length outside the choices reads "Best of n". */
export const matchLengthLabel = (n: number): string => Object.hasOwn(SETS_KEYS, n) ? t(SETS_KEYS[n as keyof typeof SETS_KEYS]) : t('online.rule.bestOf', { n });

export function ruleLabel(key: TextKey): Pick<ChipOption<unknown>, 'label' | 'icon'> {
  const id = Object.hasOwn(RULE_ICONS, key) ? RULE_ICONS[key as keyof typeof RULE_ICONS] : undefined;
  return { label: t(key), ...(id ? { icon: { id, registry } } : {}) };
}
