import '../../styles/components/match-rules.css';
import { DIFF } from '../../config/difficulty';
import type { CustomRules } from '../../config/rules';
import { t, type TextKey } from '../../i18n';
import type { SessionView } from '../context';
import { $, esc } from '../dom';
import { diffKey } from '../text-keys';
import { customRuleRowsHtml, LOCK_MARK, renderCustomRuleControls, resetButtonHtml, ruleStrip, showCustomRules } from './custom-rule-controls';
import { foldHtml } from './fold';
import { rulesChoices, speedChoices } from './rule-controls';
import { setsChoices } from './rule-names';
import { rulesLine } from './rules-line';
import { cardRow, settingCard } from './setting-card';
import { mountSummaryFold } from './summary-fold';

/**
 * The options of a local match: the bot level, and the rules folded behind one line that names them (#3257). One implementation for the
 * set-up of a match (`p` = '') and of two against two (`p` = 'tm-', #3338); `p` starts every id, because both screens sit in #cardwrap.
 * The strips: row id, control id, label key. Sets and Tempo are the card of the standard game, which the Custom rules
 * (`custom-rule-controls`, prefix `<p>cu-`) replace. Locked, each label carries the lock mark.
 */
const ROWS = {
  rules: ['r-rules', 'c-rules', 'menu.setup.rules'], diff: ['r-diff', 'c-diff', 'menu.setup.bot'], sets: ['r-sets', 'c-sets', 'menu.setup.sets'], speed: ['r-speed', 'c-speed', 'menu.setup.speed'],
} as const satisfies Record<string, readonly [row: string, controlId: string, label: TextKey]>;
type Row = keyof typeof ROWS;
const rowHtml = (p: string, r: Row): string => cardRow({ id: p + ROWS[r][0], nameId: `${p}l-${r}`, layout: 'wraps', control: `<span id="${p}${ROWS[r][1]}"></span>` });

export const matchRulesHtml = (p: string): string => `${settingCard(rowHtml(p, 'diff'))}
      ${foldHtml(`${p}m-rules`, 'menu.setup.rules', 'menu.setup.rules',
        settingCard(rowHtml(p, 'rules')) + settingCard(rowHtml(p, 'sets'), rowHtml(p, 'speed')) + customRuleRowsHtml(`${p}cu-`))}`;
/** The reset button of the rules, for the bottom row of the screen. */
export const matchRulesResetHtml = (p: string): string => resetButtonHtml(`${p}cu-`);

export interface MatchRulesView {
  /** The bot level; a match of people alone has no bot. */
  botLevel: boolean;
  /** The Standard/Custom switch is offered. */
  rulesSwitch: boolean;
  /** The Custom rules replace Sets and Tempo. */
  customRows: boolean;
  /** Nothing can change (the pause). */
  locked: boolean;
  /** Rules that apply in place of the settings, locked: those of a tournament run (#1667). */
  fixed?: CustomRules | null;
}
export interface MatchRules {
  draw(view: MatchRulesView): void;
  /** The next drawing starts folded again. */
  reset(): void;
}

/** `changed` saves the settings and draws the screen again; `redraw` only draws. */
export function mountMatchRules(p: string, s: SessionView, { changed, redraw }: { changed(): void; redraw(): void }): MatchRules {
  const fold = mountSummaryFold(`${p}m-rules`, 'menu.setup.rules', redraw);
  return {
    reset: () => { fold.reset(); },
    draw({ botLevel, rulesSwitch, customRows, locked, fixed = null }) {
      const rules = fixed ?? s.custom, rulesLocked = locked || !!fixed;
      const pick = <const T>(r: Row, options: readonly { value: T; label: string }[], value: T, set: (v: T) => void, off = locked): void => { ruleStrip($(p + ROWS[r][1]), options, value, v => { set(v); changed(); }, `${p}l-${r}`, off); };
      for (const r of Object.keys(ROWS) as Row[]) $(`${p}l-${r}`).innerHTML = esc(t(ROWS[r][2])) + (locked || (rulesLocked && r === 'rules') ? LOCK_MARK : '');
      $(`${p}r-rules`).hidden = !rulesSwitch; $(`${p}r-diff`).hidden = !botLevel;
      $(`${p}r-sets`).hidden = $(`${p}r-speed`).hidden = customRows;
      pick('rules', rulesChoices(), rules.on, v => { s.custom.on = v; }, rulesLocked);
      pick('diff', DIFF.map((_d, i) => ({ value: i, label: t(diffKey(i)) })), s.level, v => { s.level = v; });
      pick('sets', setsChoices(), s.setsMode, v => { s.setsMode = v; });
      pick('speed', speedChoices(), s.turbo, v => { s.turbo = v; });
      showCustomRules(`${p}cu-`, customRows);
      if (customRows) renderCustomRuleControls(`${p}cu-`, rules, rulesLocked, changed);
      fold.render(rulesLine({ turbo: s.turbo, setsMode: s.setsMode, custom: customRows ? rules : { ...rules, on: false } }));
      // The reset button belongs to the open rows.
      if (!fold.open()) $(`reset-${p}cu-`).hidden = true;
    },
  };
}
