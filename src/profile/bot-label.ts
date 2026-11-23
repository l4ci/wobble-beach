import { t } from '../i18n';

/** Visible text next to the drawn robot mark: the raw name stays stable across language changes. */
export function botLabel(name: string, difficultyName: string): string {
  return `${name} (${difficultyName})`;
}

/** Spoken label: says "Bot" because the robot is a drawing without text. */
export function accessibleBotLabel(name: string, difficultyName: string): string {
  return `Bot, ${name}, ${difficultyName}`;
}

export function botDifficultyName(level: number): string {
  switch (level) {
    case 0: return t('menu.diff.0');
    case 1: return t('menu.diff.1');
    case 2: return t('menu.diff.2');
    default: return t('menu.diff.unavailable');
  }
}
