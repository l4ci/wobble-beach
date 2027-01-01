import type { AccountUi, AccountView, SignOutOthersView } from '../contracts/account';
import type { TextKey } from '../../i18n';
import { t } from '../../i18n';
import { $ } from '../dom';

/** "Sign out other devices" (#2649) in the Account window: a button that expands to a box with a code request, then the code, the warning and the final button. */
export const signOutOthersHtml = (id: string): string => `<div id="${id}-row" class="actions" hidden><span class="left"><button class="danger" id="${id}" type="button" data-i18n="account.others.link"></button>
      <div class="dzbox" id="${id}-box" role="group" aria-labelledby="${id}" hidden>
        <p id="${id}-problem" role="status" aria-live="polite" hidden></p>
        <p id="${id}-text"></p>
        <div id="${id}-field" class="prow" hidden>
          <label for="${id}-code" class="rl" data-i18n="account.code.label"></label>
          <input id="${id}-code" class="lc-input" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 \\-]*" maxlength="16" spellcheck="false" autocapitalize="off" aria-describedby="${id}-hint ${id}-warning">
          <small id="${id}-hint" class="mute" data-i18n="account.code.hint"></small>
        </div>
        <p id="${id}-warning" data-i18n="account.others.warning" hidden></p>
        <div class="row"><button id="${id}-cancel" type="button"></button><button id="${id}-go" type="button" class="danger-fill"></button></div>
      </div></span></div>`;

type Problem = NonNullable<SignOutOthersView['problem']>;
const PROBLEM: Record<Problem, readonly TextKey[]> = {
  failed: ['account.others.failed'],
  unknown: ['account.others.unknown'],
  'rate-limited': ['account.status.rate-limited', 'account.status.rate-limited.hint'],
  'wrong-code': ['account.status.wrong-code', 'account.status.wrong-code.hint'],
  'code-locked': ['account.status.code-locked', 'account.status.code-locked.hint'],
  'code-expired': ['account.status.code-expired', 'account.status.code-expired.hint'],
};

export interface SignOutOthersModel {
  readonly visible: boolean; readonly open: boolean;
  readonly stage: 'request' | 'code' | 'done';
  /** Null where the problem line says it all. After a lost answer no text claims that nothing has ended yet. */
  readonly text: TextKey | null;
  /** One line; a problem with a title and a hint has both. */
  readonly problem: readonly TextKey[];
  readonly go: TextKey | null;
}
/** The box needs a session; a step under way or a problem keeps it open on its own. */
export function signOutOthersModel(view: AccountView, opened: boolean): SignOutOthersModel {
  const { stage, problem, unsettled }: SignOutOthersView = view.signOutOthers ?? { stage: 'idle', problem: null };
  const base = { visible: !!view.session && view.enabled, open: opened || stage !== 'idle' || problem !== null, problem: problem ? PROBLEM[problem] : [] };
  if (stage === 'done') return { ...base, stage: 'done', text: 'account.others.done', go: null };
  if (stage === 'code') return { ...base, stage: 'code', text: problem === 'unknown' ? null : unsettled ? 'account.others.unsettled' : 'account.others.codeText', go: 'account.others.link' };
  return { ...base, stage: 'request', text: problem && unsettled ? problem === 'unknown' ? null : 'account.others.unsettled' : 'account.others.text', go: 'account.others.request' };
}

const problemText = (keys: readonly TextKey[]): string => keys.map((key, i) => t(key) + (i < keys.length - 1 ? '.' : '')).join(' ');

export function mountSignOutOthers(id: string, account: () => AccountUi | null | undefined): { render(): void; note(): string | null } {
  const el = (part: string): HTMLElement => $(`${id}-${part}`);
  const input = $<HTMLInputElement>(`${id}-code`), go = $<HTMLButtonElement>(`${id}-go`), cancel = $<HTMLButtonElement>(`${id}-cancel`);
  let opened = false, shown: string | null = null;
  const modelOf = (): SignOutOthersModel | null => { const view = account()?.view; return view ? signOutOthersModel(view, opened) : null; };
  function render(): void {
    const view = account()?.view, m = modelOf();
    if (!view || !m) return;
    // Another sign-in starts from the beginning: neither the box nor a typed code belongs to it.
    const owner = view.session?.csrfToken ?? null;
    if (owner !== shown) { shown = owner; opened = false; input.value = ''; render(); return; }
    el('row').hidden = !m.visible;
    $(id).hidden = m.open; el('box').hidden = !m.open;
    el('text').hidden = m.text === null; el('text').textContent = m.text ? t(m.text) : '';
    el('problem').hidden = m.problem.length === 0;
    el('problem').textContent = problemText(m.problem);
    el('field').hidden = m.stage !== 'code'; el('warning').hidden = m.stage !== 'code';
    if (m.stage !== 'code') input.value = '';
    cancel.textContent = t(m.stage === 'done' ? 'account.delete.hide' : 'screens.common.cancel');
    go.hidden = m.go === null;
    if (m.go) go.textContent = t(m.go);
    // The field stays usable, so a session read in the background does not take the focus from a player who types.
    $<HTMLButtonElement>(id).disabled = go.disabled = cancel.disabled = view.busy;
  }
  $(id).addEventListener('click', () => { opened = true; render(); go.focus(); });
  cancel.addEventListener('click', () => {
    opened = false; input.value = '';
    account()?.actions.dismissSignOutOthers?.();
    render(); $(id).focus();
  });
  // Only this button acts: Enter in the code field does not pass the warning unseen.
  go.addEventListener('click', () => { void act(); });
  async function act(): Promise<void> {
    const ui = account(), before = modelOf();
    if (!ui || !before || ui.view.busy) return;
    await (before.stage === 'code' ? ui.actions.confirmSignOutOthers?.(input.value) : ui.actions.requestSignOutOthers?.());
    render();
    const after = modelOf();
    if (!after?.visible || !after.open) return;
    // The pressed button was disabled during the request and lost the focus.
    if (after.stage === 'done') cancel.focus();
    else if (after.stage === 'code' && (before.stage !== 'code' || ui.view.signOutOthers?.problem === 'wrong-code')) { input.focus(); input.select(); }
    else go.focus();
  }
  /** What the box says in a few words, for the closed "Manage account" line (#3260); null while it has nothing to tell. */
  function note(): string | null {
    const m = modelOf();
    if (!m?.visible) return null;
    if (m.problem.length) return problemText(m.problem);
    return m.stage === 'code' ? t('account.manage.mail') : m.stage === 'done' && m.text ? t(m.text) : null;
  }
  return { render, note };
}
