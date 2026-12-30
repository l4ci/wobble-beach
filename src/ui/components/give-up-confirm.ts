import { t } from '../../i18n';

/**
 * The confirmation before a bot, career or weekly event match is given up: the warning, Cancel and Give up. The match-in-progress
 * notice (#2407) and the pause screen (#2734) share it. The notice mounts on two screens, so its parts carry data attributes; an id is optional.
 */
export const giveUpConfirmHtml = (id = ''): string => `<div${id ? ` id="${id}"` : ''} class="om-sure" data-om-sure hidden><p data-om-sure-text></p><div class="om-actions"><button type="button" class="btn" data-om-cancel></button><button type="button" class="btn danger-fill" data-om-yes></button></div></div>`;

/** Wires the markup above; `el` is its root. The owner hides its own controls while the question is open. */
export function bindGiveUpConfirm(el: HTMLElement, on: { cancel(): void; confirm(): void }) {
  const q = (selector: string): HTMLElement => el.querySelector<HTMLElement>(selector)!;
  const write = (selector: string, text: string): void => { const node = q(selector); if (node.textContent !== text) node.textContent = text; };
  q('[data-om-cancel]').addEventListener('click', () => on.cancel());
  q('[data-om-yes]').addEventListener('click', () => on.confirm());
  return {
    /** Opening puts the focus on Cancel, so a repeated press gives up nothing. */
    open(asking: boolean): void { el.hidden = !asking; if (asking) q('[data-om-cancel]').focus(); },
    render(text = t('screens.menu.openMatchSure'), yes = t('menu.pause.giveUp')): void {
      write('[data-om-sure-text]', text);
      write('[data-om-cancel]', t('screens.common.cancel')); write('[data-om-yes]', yes);
    },
  };
}
