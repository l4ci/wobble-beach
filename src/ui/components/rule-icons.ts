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
} as const;

export function ruleLabel(key: TextKey): Pick<ChipOption<unknown>, 'label' | 'icon'> {
  const id = Object.hasOwn(RULE_ICONS, key) ? RULE_ICONS[key as keyof typeof RULE_ICONS] : undefined;
  return { label: t(key), ...(id ? { icon: { id, registry } } : {}) };
}
