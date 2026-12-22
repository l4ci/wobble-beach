import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AccountReply } from '../../../src/app/account-request';
import { createAccountService } from '../../../src/app/account-service';
import { LANGS, setLang, t } from '../../../src/i18n';
import { mountSignOutOthers, signOutOthersHtml, signOutOthersModel } from '../../../src/ui/components/sign-out-others';
import type { AccountUi, AccountView, SignOutOthersView } from '../../../src/ui/contracts/account';
import { memoryAccount, replyOf } from '../app/memory-account';
import { fakeDom } from './fake-dom';

const session = { accountId: 'a1', isAdmin: false, email: 'p@example.com', csrfToken: 'c' };
const view = (stage: SignOutOthersView['stage'], problem: SignOutOthersView['problem'] = null): AccountView =>
  ({ enabled: true, session, status: 'idle', pendingConfirmation: false, busy: false, signOutOthers: { stage, problem } });
afterEach(() => { setLang('de'); vi.unstubAllGlobals(); });

describe('2649 model', () => {
  it('opens on a click, a running step or a problem, and only for a signed-in player', () => {
    expect(signOutOthersModel(view('idle'), false)).toMatchObject({ visible: true, open: false, stage: 'request' });
    expect(signOutOthersModel(view('idle'), true)).toMatchObject({ open: true, go: 'account.others.request' });
    expect(signOutOthersModel(view('idle', 'code-expired'), false)).toMatchObject({ open: true, stage: 'request' });
    expect(signOutOthersModel(view('code'), false)).toMatchObject({ open: true, stage: 'code', go: 'account.others.link' });
    expect(signOutOthersModel(view('done'), false)).toMatchObject({ open: true, stage: 'done', go: null });
    expect(signOutOthersModel({ ...view('idle'), session: null }, true).visible).toBe(false);
  });
  it('names the ordinary sign-out by its button and keeps both labels apart in every language', () => {
    for (const lang of LANGS) {
      setLang(lang);
      expect(t('account.others.text'), lang).toContain(t('account.logout'));
      expect(t('account.others.link'), lang).not.toBe(t('account.logout'));
    }
  });
});

describe('2649 box', () => {
  async function rig(...answers: AccountReply[]) {
    const queue = [replyOf(200, session), ...answers];
    const mem = memoryAccount(() => queue.shift() ?? { kind: 'failed', status: 0, body: undefined, retryAfterMs: null });
    const focused: string[] = [];
    const d = fakeDom({ hidden: true, extend: () => ({ focus: vi.fn(), select: vi.fn() }) });
    let render = (): void => {};
    const service = createAccountService({ requests: mem.for, changed: () => render() });
    const ui = { ready: true, view: service.view, actions: service, open() {} } satisfies AccountUi;
    await service.refresh();
    expect(signOutOthersHtml('x')).toContain('id="x-go"');
    const box = mountSignOutOthers('x', () => ui); render = box.render; box.render();
    for (const id of ['x', 'x-go', 'x-code', 'x-cancel']) d.get(id).focus = vi.fn(() => { focused.push(id); });
    const go = async (): Promise<void> => { d.get('x-go').fire('click'); await vi.waitFor(() => { expect(service.view.busy).toBe(false); }); await Promise.resolve(); await Promise.resolve(); };
    return { d, go, service, focus: () => focused.at(-1), later: () => mem.requests.slice(1) };
  }
  const sent = () => replyOf(202, { status: 'sent' });

  it('shows the warning beside the final button in every language before anything is confirmed', async () => {
    const r = await rig(sent());
    r.d.get('x').fire('click');
    expect(r.d.get('x-warning').hidden).toBe(true);
    await r.go();
    for (const lang of LANGS) {
      setLang(lang);
      expect(r.d.get('x-warning').hidden, lang).toBe(false);
      expect(t('account.others.warning'), lang).not.toBe('account.others.warning');
    }
    expect(r.later()).toHaveLength(1);
  });

  it('moves the focus with the steps and returns it to the link after Cancel', async () => {
    const r = await rig(sent(), replyOf(403, { error: 'wrong-code' }), replyOf(204, null));
    r.d.get('x').fire('click'); expect(r.focus()).toBe('x-go');
    await r.go(); expect(r.focus()).toBe('x-code');
    r.d.get('x-code').value = '111111';
    await r.go(); expect(r.focus()).toBe('x-code');
    r.d.get('x-code').value = '048213';
    await r.go(); expect(r.focus()).toBe('x-cancel');
    expect(r.d.get('x-go').hidden).toBe(true);
    expect(r.d.get('x-code').value).toBe('');
    r.d.get('x-cancel').fire('click');
    expect(r.focus()).toBe('x');
    expect(r.d.get('x-box').hidden).toBe(true);
  });

  it('keeps the code after a lost answer, so the same button settles it', async () => {
    const r = await rig(sent(), { kind: 'failed', status: 0, body: undefined, retryAfterMs: null }, replyOf(204, null));
    r.d.get('x').fire('click'); await r.go();
    r.d.get('x-code').value = '048213';
    await r.go();
    expect(r.d.get('x-problem').textContent).toBe(t('account.others.unknown'));
    // "All devices stay signed in until you confirm" may no longer be true.
    expect(r.d.get('x-text').hidden).toBe(true);
    expect(r.d.get('x-code').value).toBe('048213');
    expect(r.focus()).toBe('x-go');
    await r.go();
    expect(r.d.get('x-text').textContent).toBe(t('account.others.done'));
  });

  it.each([
    ['a rate limit', replyOf(429, { error: 'rate-limit' }), 'account.status.rate-limited.hint'],
    ['a wrong code', replyOf(403, { error: 'wrong-code' }), 'account.status.wrong-code.hint'],
  ] as const)('after a lost answer, %s never brings back that all devices are still signed in', async (_name, refusal, hint) => {
    const r = await rig(sent(), { kind: 'failed', status: 0, body: undefined, retryAfterMs: null }, refusal);
    r.d.get('x').fire('click'); await r.go();
    expect(r.d.get('x-text').textContent).toBe(t('account.others.codeText'));
    r.d.get('x-code').value = '048213';
    await r.go(); await r.go();
    expect(r.d.get('x-problem').textContent).toContain(t(hint));
    expect(r.d.get('x-text').textContent).not.toBe(t('account.others.codeText'));
    expect(r.d.get('x-text').textContent).toBe(t('account.others.unsettled'));
  });

  it('cancelling the code step sends nothing and clears the code', async () => {
    const r = await rig(sent());
    r.d.get('x').fire('click'); await r.go();
    r.d.get('x-code').value = '048213';
    r.d.get('x-cancel').fire('click');
    expect(r.later()).toHaveLength(1);
    expect(r.d.get('x-code').value).toBe('');
    expect(r.service.view.signOutOthers).toEqual({ stage: 'idle', problem: null });
  });
});
