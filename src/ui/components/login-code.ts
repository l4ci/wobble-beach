import { $ } from '../dom';

/**
 * The field for the 6-digit code of a sign-in mail. The account tab and the onboarding login view share it.
 * Markup only: `mountLoginCode` wires it. The caller owns the error text (its own status line) and hands the
 * raw input to `AccountActions.submitCode`, which strips spaces and dashes and checks for six digits.
 */
export function loginCodeHtml(id: string): string {
  return `<form id="${id}-form" class="lc-form" autocomplete="off" hidden>
      <div class="prow">
        <label for="${id}" class="rl" data-i18n="account.code.label"></label>
        <input id="${id}" class="lc-input" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 \\-]*" maxlength="16" spellcheck="false" autocapitalize="off" required aria-describedby="${id}-hint">
        <button id="${id}-send" class="btn primary" type="submit" data-i18n="account.code.send"></button>
      </div>
      <small id="${id}-hint" class="mute" data-i18n="account.code.hint"></small>
    </form>`;
}

export interface LoginCodeField {
  /** Shows or hides the whole field. */
  show(visible: boolean): void;
  /** A busy request locks the field; the typed digits stay. */
  setBusy(busy: boolean): void;
  /** After a wrong code: the field stays usable, its digits are selected so typing replaces them. */
  retry(): void;
  clear(): void;
}

export function mountLoginCode(id: string, submit: (raw: string) => void): LoginCodeField {
  const form = $(`${id}-form`) as HTMLFormElement, input = $(id) as HTMLInputElement, send = $(`${id}-send`) as HTMLButtonElement;
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (input.value.trim() !== '') submit(input.value);
  });
  return {
    show: visible => { form.hidden = !visible; },
    setBusy: busy => { input.disabled = busy; send.disabled = busy; },
    retry: () => { input.focus(); input.select(); },
    clear: () => { input.value = ''; },
  };
}
