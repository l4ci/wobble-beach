import { t } from '../../i18n';

/** One modal decision; the coordinator owns the pending destination, never the dialog. */
export function mountNavigationLeave(root: HTMLElement) {
  const dialog = document.createElement('dialog');
  dialog.id = 'navigation-leave';
  // A tap on the backdrop stays, through the same cancel path as Escape (#1784 F6).
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', 'navigation-leave-title');
  dialog.setAttribute('aria-describedby', 'navigation-leave-body');
  dialog.innerHTML = '<h2 id="navigation-leave-title"></h2><p id="navigation-leave-body"></p><div class="navigation-leave-actions"><button class="btn primary" id="navigation-stay"></button><button class="btn" id="navigation-confirm-leave"></button></div>';
  root.append(dialog);
  let answer: ((leave: boolean) => void) | null = null;
  let origin: HTMLElement | null = null;
  function settle(leave: boolean): void {
    const resolve = answer; answer = null;
    dialog.close();
    if (!leave && origin?.isConnected) origin.focus();
    resolve?.(leave);
  }
  dialog.querySelector('#navigation-stay')!.addEventListener('click', () => settle(false));
  dialog.querySelector('#navigation-confirm-leave')!.addEventListener('click', () => settle(true));
  dialog.addEventListener('cancel', event => { event.preventDefault(); settle(false); });
  // Global game controls must not receive keys pressed inside this modal.
  dialog.addEventListener('keydown', event => event.stopPropagation());
  const ask = (resolve: (leave: boolean) => void): void => {
    answer = resolve;
    dialog.querySelector('#navigation-leave-title')!.textContent = t('screens.navigation.leaveTitle');
    dialog.querySelector('#navigation-leave-body')!.textContent = t('screens.navigation.leaveBody');
    dialog.querySelector('#navigation-stay')!.textContent = t('screens.navigation.stay');
    dialog.querySelector('#navigation-confirm-leave')!.textContent = t('screens.navigation.leave');
    if (!dialog.open) { origin = document.activeElement as HTMLElement | null; dialog.showModal(); }
    (dialog.querySelector('#navigation-stay') as HTMLElement).focus();
  };
  return Object.assign(ask, { cancel(): void { if (answer) settle(false); } });
}
