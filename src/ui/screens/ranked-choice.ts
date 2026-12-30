import { RANKED_MODES, type RankedMode } from '@wobble/shared/protocol';
import { effTarget, searchRules, speedFactor } from '../../config/rules';
import { t } from '../../i18n';
import { closeButton } from '../components/close-button';
import { paintModeScenes, modeScene } from '../components/mode-icons';
import { modeName, profileRanks, rankLabel, type ModeRank } from '../components/profile-rank';
import type { ScreenRegistry, SessionView, UiActions } from '../context';
import type { CloudPorts } from '../contracts/cloud';
import { esc, replay } from '../dom';
import { applyI18n } from '../i18n-dom';
import type { HomeReturn, ScreenRouter } from '../router';
import { RANKED_DEF } from './defs';
import { insertCard, setCardTitle, type ScreenHandle } from './types';

/** What a tile says of its mode: the rules a ranked match of it runs on, read from the one rule table. */
export function rankedRuleLines(mode: RankedMode): [string, string] {
  const rules = searchRules(mode), percent = Math.round((speedFactor(rules) - 1) * 100);
  return [percent > 0 ? t('screens.ranked.faster', { percent }) : t('screens.ranked.normal'), t('screens.ranked.points', { points: effTarget(rules) })];
}

/** The place of one mode under its rules; the mode's name stands above it already. */
const placeOf = (ranks: readonly ModeRank[], mode: RankedMode): string | null => {
  const own = ranks.find(r => (r.mode ?? 'classic') === mode);
  return own ? rankLabel({ mode: null, rank: own.rank }) : null;
};

const tile = (mode: RankedMode): string => `<button type="button" class="modebtn" id="rk-${mode}">
    ${modeScene(mode === 'turbo' ? 'turbo' : 'ranked')}<span class="mode-name" data-fit></span><span class="rk-rule"></span><span class="rk-rank" hidden></span><span class="rk-last" data-i18n="screens.ranked.last" hidden></span>
  </button>`;

const HTML = `<div id="m-ranked" class="cv menu-style" hidden>
  <p class="rk-lead" data-i18n="screens.ranked.lead"></p>
  <div class="rk-tiles">${RANKED_MODES.map(tile).join('')}</div>
  ${closeButton('rk-back', 'screens.common.close')}
</div>`;

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface RankedChoicePorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  actions: { readonly online: Pick<UiActions['online'], 'ranked'> };
  screens: Pick<ScreenRegistry, 'onlineStatus'>;
  session: Pick<SessionView, 'profile'>;
  cloud?: { leaderboard: Pick<CloudPorts['leaderboard'], 'view' | 'lastMode'>; board: Pick<CloudPorts['board'], 'view'> } | null;
}

/**
 * The board that asks for the ranked mode (#2926): two tiles, and one tap starts the search in that mode. The mode played last only carries a
 * mark and the first focus. It opens only while the server has both modes.
 */
export function mountRankedChoice(root: HTMLElement, ctx: RankedChoicePorts): ScreenHandle & { open(): void } {
  const el = insertCard(root, RANKED_DEF.id, HTML);
  const button = (mode: RankedMode): HTMLButtonElement => el.querySelector<HTMLButtonElement>(`#rk-${mode}`)!;
  function render(): void {
    applyI18n(el);
    if (!el.hidden) { setCardTitle(t('menu.online.ranked')); paintModeScenes(el, null); }
    const p = ctx.session.profile, last = ctx.cloud?.leaderboard.lastMode() ?? null;
    const ranks = p && ctx.cloud ? profileRanks(ctx.cloud.leaderboard.view(), ctx.cloud.board.view().boardProfileId, p.id) : [];
    for (const mode of RANKED_MODES) {
      const b = button(mode), place = placeOf(ranks, mode), rank = b.querySelector<HTMLElement>('.rk-rank')!;
      b.querySelector<HTMLElement>('.mode-name')!.textContent = modeName(mode);
      b.querySelector<HTMLElement>('.rk-rule')!.innerHTML = rankedRuleLines(mode).map(esc).join('<br>');
      rank.hidden = place === null; rank.textContent = place ?? '';
      b.querySelector<HTMLElement>('.rk-last')!.hidden = mode !== last;
    }
  }
  for (const mode of RANKED_MODES) button(mode).addEventListener('click', () => {
    el.dataset.returnFocus = `rk-${mode}`;   // a cancelled search lands here again, on the tile that started it
    ctx.actions.online.ranked(mode);
    ctx.screens.onlineStatus.open('play');
  });
  // Without an earlier history entry the app runs this handler; the play screen puts the focus back on its Ranked tile.
  el.querySelector('#rk-back')!.addEventListener('click', () => { ctx.home.to('m-sub'); });
  const open = (): void => {
    const last = ctx.cloud?.leaderboard.lastMode();
    if (last) el.dataset.returnFocus = `rk-${last}`;
    ctx.router.show(RANKED_DEF.id); render(); replay(el);
  };
  return { el, def: RANKED_DEF, render, open };
}
