import { fullscreenCases } from './cases/fullscreen';
import { iconSet } from './cases/icon-set';
import { iconInkComparison } from './cases/icon-ink-comparison';
import { questCases } from './cases/quests';
import { weeklyEvents } from './cases/weekly-event';
import { iconTooltip } from './cases/icon-tooltip';
import { controls } from './cases/controls';
import { menu } from './cases/menu';
import { canvas } from './cases/canvas';
import { foundations } from './cases/foundations';
import { feedback } from './cases/feedback';
import { screens } from './cases/screens';
import { profileCases } from './cases/profile';
import { stats } from './cases/stats';
import { registry } from './cases/registry';
import { accountAdmin } from './cases/account';
import { leaderboardCases } from './cases/leaderboard';
import { replays } from './cases/replays';
import { online } from './cases/online';
import { chrome } from './cases/chrome';
import { legal } from './cases/legal';

/** A declared case is an executable example, never a completeness badge for its source owner. */
export const cases = [...fullscreenCases, ...questCases, ...weeklyEvents, ...foundations, ...controls, iconTooltip, ...registry, iconSet, iconInkComparison, ...feedback, ...screens, ...profileCases, ...stats, ...accountAdmin, ...leaderboardCases, ...replays, ...online, ...chrome, ...menu, ...canvas, ...legal];
export const findCase = (id: string | null) => cases.find(item => item.id === id);

/** This protects only the original tracer set, not exhaustive production source coverage. */
export const requiredTracerCases = [
  'chips-basic', 'chips-locked', 'chips-colors', 'help-tip', 'help-tip-upward',
  'settings-default', 'settings-tilt-permission', 'settings-paused-participants', 'canvas-hud',
] as const;
export function assertTracerCases(entries: readonly { id: string }[]): void {
  const missing = requiredTracerCases.filter(id => !entries.some(entry => entry.id === id));
  if (missing.length) throw new Error(`Missing tracer cases: ${missing.join(', ')}`);
}
