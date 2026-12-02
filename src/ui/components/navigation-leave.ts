import { t } from '../../i18n';
import { nativeDialog } from './native-dialog';

/** One modal decision; the coordinator owns the pending destination, never the dialog. */
export function mountNavigationLeave(root: HTMLElement) {
  const dialog = document.createElement('dialog');
  dialog.id = 'navigation-leave';
  dialog.setAttribute('aria-labelledby', 'navigation-leave-title');
  dialog.setAttribute('aria-describedby', 'navigation-leave-body');
  dialog.innerHTML = '<h2 id="navigation-leave-title"></h2><p id="navigation-leave-body"></p><div class="navigation-leave-actions"><button class="btn primary" id="navigation-stay"></button><button class="btn" id="navigation-confirm-leave"></button></div>';
  root.append(dialog);
  // Escape and a tap on the backdrop stay (#1784 F6).
  const modal = nativeDialog(dialog, { dismiss: () => settle(false) });
  const stay = dialog.querySelector<HTMLButtonElement>('#navigation-stay')!;
  let answer: ((leave: boolean) => void) | null = null;
  function settle(leave: boolean): void {
    const resolve = answer; answer = null;
    modal.close(!leave);
    resolve?.(leave);
  }
  stay.addEventListener('click', () => settle(false));
  dialog.querySelector('#navigation-confirm-leave')!.addEventListener('click', () => settle(true));
  const ask = (resolve: (leave: boolean) => void): void => {
    answer = resolve;
    dialog.querySelector('#navigation-leave-title')!.textContent = t('screens.navigation.leaveTitle');
    dialog.querySelector('#navigation-leave-body')!.textContent = t('screens.navigation.leaveBody');
    stay.textContent = t('screens.navigation.stay');
    dialog.querySelector('#navigation-confirm-leave')!.textContent = t('screens.navigation.leave');
    modal.show(stay);
  };
  return Object.assign(ask, { cancel(): void { if (answer) settle(false); } });
}
