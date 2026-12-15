import { dismissStack } from '../dismiss-stack';

/**
 * The mechanics of a native modal `<dialog>` that asks one question (#1825): the fullscreen offer, the referral offer and
 * the navigation-leave question. Escape and a light dismiss (`closedby="any"`) reach `dismiss` instead of closing the
 * dialog, so the owner decides the answer. Keys pressed inside never reach the global game controls. `show` remembers the
 * element that had the focus and `close` gives it back. The owner keeps its content, its answer and when it may open.
 *
 * `dimTap` is for a host that fills the viewport (the board host): the dim is the dialog's own box, so the native light
 * dismiss never sees a tap on it (#1784 F6). Like the native light dismiss, press and release must both land on the dim.
 */
export function nativeDialog(dialog: HTMLDialogElement, options: { dismiss: () => void; dimTap?: boolean }) {
  const { dismiss } = options;
  dialog.setAttribute('closedby', 'any');
  if (options.dimTap) {
    // A click on a press that starts or ends inside the board still targets the dialog (their common ancestor), so the
    // pointerdown and pointerup targets decide, not the click's.
    let pressedOnDim = false, releasedOnDim = false;
    dialog.addEventListener('pointerdown', event => { pressedOnDim = event.target === dialog; });
    dialog.addEventListener('pointerup', event => { releasedOnDim = event.target === dialog; });
    dialog.addEventListener('click', event => {
      if (pressedOnDim && releasedOnDim && event.target === dialog) dismiss();
      pressedOnDim = releasedOnDim = false;
    });
  }
  dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  // Back from the menu (gamepad B, the X) reaches `dismiss` like Escape while the dialog is open (#2221).
  let leaveStack: (() => void) | null = null;
  const offStack = (): void => { leaveStack?.(); leaveStack = null; };
  // A close the dialog makes itself also takes it off. The event comes a task later: a show() in between pushed a new layer,
  // and the open dialog keeps it.
  dialog.addEventListener('close', () => { if (!dialog.open) offStack(); });
  let origin: HTMLElement | null = null;
  return {
    /** Opens it unless it is open, then focuses `first` either way. */
    show(first: HTMLElement): void {
      if (!dialog.open) {
        origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        dialog.showModal();
        offStack();
        leaveStack = dismissStack.push({ close: () => { dismiss(); return true; } });
      }
      first.focus();
    },
    /** `returnFocus` is false when the focus should stay where the answer sends it. */
    close(returnFocus = true): void {
      if (!dialog.open) return;
      dialog.close(); offStack();
      if (returnFocus && origin?.isConnected) origin.focus({ preventScroll: true });
    },
  };
}
