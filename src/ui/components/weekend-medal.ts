import css from '../../styles/components/weekend-medal.css?inline';
import { t } from '../../i18n';
import { registry as achievements } from '../../render/icons/achievement-registry';
import { registry as quests } from '../../render/icons/quest-registry';
import { closeButton, closeLabel } from './close-button';
import { icon } from './icon';
import { mountModalPopup } from './modal-popup';
import { eventTimeLeft, timeLeftHtml } from './weekly-event-entry';

/** XP has no icon of its own: the star of the achievements stands for it. */
const STAR = icon('achievement:star', achievements), COIN = icon('quest:coin', quests);

/** Sixteen rays: 32 corners, in turn on the outer and the inner circle around the middle of the 96 px drawing. */
const RAYS = Array.from({ length: 32 }, (_, i) => {
  const r = i % 2 ? 40 : 47, a = i * Math.PI / 16 - Math.PI / 2;
  return `${(48 + r * Math.cos(a)).toFixed(1)},${(48 + r * Math.sin(a)).toFixed(1)}`;
}).join(' ');
const MEDAL = `<svg class="wk-burst" viewBox="0 0 96 96" aria-hidden="true" focusable="false"><polygon points="${RAYS}"/><circle cx="48" cy="48" r="35"/><circle class="wk-dots" cx="48" cy="48" r="30.5"/></svg>
  <span class="wk-shine"></span><span class="wk-x2"></span><span class="wk-pair">${STAR}${COIN}</span><span class="wk-ribbon" data-fit></span>`;

/** The styles come as text in this file (as in `app/late-styles.ts`): Vite does not ask again for a stylesheet that failed once (#3061). */
let sheet: HTMLStyleElement | undefined;
function addStyles(): void {
  if (sheet) return;
  sheet = document.createElement('style');
  sheet.textContent = css;
  document.head.append(sheet);
}

const write = (root: HTMLElement, texts: readonly (readonly [selector: string, text: string])[]): void => {
  for (const [selector, text] of texts) {
    const node = root.querySelector<HTMLElement>(selector)!;
    if (node.textContent !== text) node.textContent = text;
  }
};

/**
 * The weekend medal (#2992, design A) in `container`: a button that opens the details (what doubles, the days, the time left)
 * as a modal popup over `popupHost`, the screen element. The home row shows the whole medal, the play heading a small one
 * without the ribbon. The popup exists only while it is open, so a closed screen carries no second board title or close X.
 */
export function mountWeekendMedal(container: HTMLElement, popupHost: HTMLElement): { render(factor: number, endsAt: number | null, now: number): void } {
  addStyles();
  const popId = `${popupHost.id}-weekend-details`;
  let medal: HTMLButtonElement | null = null;
  let open: { pop: HTMLElement; dispose(): void } | null = null;
  let last: [factor: number, endsAt: number | null, now: number] = [1, null, 0];

  function openDetails(opener: HTMLButtonElement): void {
    if (open) return;
    const pop = document.createElement('div');
    pop.className = 'modal-pop weekend-pop'; pop.id = popId; pop.hidden = true;
    pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-modal', 'true'); pop.setAttribute('aria-labelledby', `${popId}-title`);
    pop.innerHTML = `<section class="board narrow"><div class="ptitle"><h1 id="${popId}-title" data-fit></h1></div>
      <div class="board-body"><div class="wk-tiles"><p>${STAR}<b data-weekend-xp></b></p><p>${COIN}<b data-weekend-gold></b></p></div>
      <p data-weekend-rule></p><p class="wk-left">${timeLeftHtml('data-weekend-countdown')}</p></div>
      ${closeButton(`${popId}-close`, 'screens.common.close')}</section>`;
    popupHost.appendChild(pop);
    const popup = mountModalPopup({ pop, host: popupHost, opener, closeButton: pop.querySelector<HTMLElement>('.pclose')! });
    // Every close path (X, Escape, Back, backdrop, leaving the screen) hides the popup; then it goes.
    const closed = new MutationObserver(() => { if (pop.hidden) dispose(); });
    const dispose = (): void => { closed.disconnect(); popup.dispose(); pop.remove(); if (open?.pop === pop) open = null; };
    open = { pop, dispose };
    render(...last);
    popup.open();
    closed.observe(pop, { attributes: true, attributeFilter: ['hidden'] });
  }

  /** `endsAt` is null outside the weekend and in Purist: no medal. */
  function render(factor: number, endsAt: number | null, now: number): void {
    last = [factor, endsAt, now];
    if (endsAt === null) {
      // The bonus ended (or Purist): an open popup lost its reason, so it closes without moving the focus anywhere.
      open?.dispose(); medal?.remove(); medal = null;
      return;
    }
    if (!medal) {
      const button = medal = document.createElement('button');
      button.type = 'button'; button.className = 'weekend-bonus'; button.id = `${popupHost.id}-weekend`; button.dataset.padAbove = '';
      button.setAttribute('aria-haspopup', 'dialog'); button.setAttribute('aria-expanded', 'false');
      button.innerHTML = MEDAL;
      button.addEventListener('click', () => openDetails(button));
      container.appendChild(button);
    }
    write(medal, [['.wk-x2', `×${factor}`], ['.wk-ribbon', t('screens.weekend.badge')]]);
    const label = t('screens.weekend.open');
    if (medal.getAttribute('aria-label') !== label) medal.setAttribute('aria-label', label);
    if (!open) return;
    write(open.pop, [
      ['h1', t('screens.weekend.title')],
      ['[data-weekend-xp]', t('screens.weekend.xp', { factor })],
      ['[data-weekend-gold]', t('screens.weekend.gold', { factor })],
      ['[data-weekend-rule]', t('screens.weekend.rule')],
      ['[data-weekend-countdown]', eventTimeLeft(endsAt, now)],
    ]);
    const close = closeLabel(open.pop.querySelector<HTMLElement>('.pclose')!), closeText = t('screens.common.close');
    if (close.textContent !== closeText) close.textContent = closeText;
  }
  return { render };
}
