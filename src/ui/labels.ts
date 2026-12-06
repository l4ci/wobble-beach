import { t } from '../i18n';

/** UI labels shared by several screens. Live getters: each read uses the active language. */
export const DEV_LABEL: Record<string, string> = {
  get gamepad() { return t('screens.device.gamepad'); },
  get mouse() { return t('screens.device.mouse'); },
  wasd: 'WASD',
  arrows: '← ↑ →',
  get touch() { return t('screens.device.touch'); },
  get tilt() { return t('screens.device.tilt'); },
};
