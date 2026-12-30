import { getLang, t } from '../i18n';

/** UI labels shared by several screens. Live getters: each read uses the active language. */
export const DEV_LABEL: Record<string, string> = {
  get gamepad() { return t('screens.device.gamepad'); },
  get mouse() { return t('screens.device.mouse'); },
  wasd: 'WASD',
  arrows: '← ↑ →',
  get touch() { return t('screens.device.touch'); },
  get tilt() { return t('screens.device.tilt'); },
};

/** Own line of an unlock toast (#1406): a paying tier names its reward ready to claim; `gold` 0 adds no line. */
export function unlockToastNote(gold: number): string | undefined {
  return gold > 0 ? t('screens.ach.rewardReady', { gold }) : undefined;
}

/** The day of an invitation or a friendship in the game's language. */
export const referralDate = (ms: number): string => new Date(ms).toLocaleDateString(getLang(), { dateStyle: 'medium' });
