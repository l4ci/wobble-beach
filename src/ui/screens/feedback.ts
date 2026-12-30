import { FEEDBACK_RATINGS, FEEDBACK_TEXT_MAX, type FeedbackKind, type FeedbackRating } from '@wobble/shared/protocol';
import type { ScreenId } from '../../config/screens';
import { getLang, isLang, langLabel, t, type TextKey } from '../../i18n';
import type { FeedbackAccount, FeedbackAttachment, FeedbackDraft, FeedbackOutcome, FeedbackUi } from '../contracts/feedback';
import { choiceStrip } from '../components/choice-strip';
import { keepControlFocus } from '../components/chips';
import { closeButton } from '../components/close-button';
import { ratingFace } from '../components/rating-faces';
import { cardRow, sectionHeading, settingCard, tabHead } from '../components/setting-card';
import { tabRow } from '../components/tab-row';
import { $ } from '../dom';
import { applyI18n } from '../i18n-dom';
import type { HomeReturn, ScreenRouter } from '../router';
import { FEEDBACK_DEF } from './defs';
import { insertCard, setCardTitle, type ScreenHandle } from './types';

const TABS: readonly { id: FeedbackKind; label: TextKey }[] = [{ id: 'feedback', label: 'feedback.title' }, { id: 'bug', label: 'feedback.bug' }];
/** What the player reads after a try. The closed form and the thanks stand alone; the others stand above Send. */
const SAYS: Record<FeedbackOutcome, TextKey> = {
  sent: 'feedback.sent', 'sent-without-replay': 'feedback.sentNoReplay', closed: 'feedback.closed', 'too-many': 'feedback.tooMany', 'signed-out': 'feedback.signedOut', refused: 'feedback.refused', failed: 'feedback.failed',
};
/** The screens the form is opened from; another one shows its id, which is what is sent. */
const SCREEN: Partial<Record<ScreenId, TextKey>> = {
  'm-settings': 'screens.title.settings', 'm-step1': 'feedback.home', 'm-feedback': 'feedback.title', 'm-tour': 'menu.tsetup.title', 'm-online': 'online.title', 'm-online-status': 'online.title',
};

const face = (rating: FeedbackRating): string =>
  `<button type="button" class="fb-face" id="fb-rate-${rating}">${ratingFace(rating)}<span data-i18n="feedback.rate.${rating}"></span></button>`;
const dataRow = (text: TextKey, id: string): string => cardRow({ text, layout: 'wraps', control: `<span class="row-value" id="${id}"></span>` });

const HTML = `<div id="m-feedback" class="cv menu-style" hidden>
      ${tabHead('fb-tabs')}
      <div id="fb-panel" role="tabpanel">
        <div id="fb-form">
          <div id="fb-rating"><h2 class="section-head" id="fb-ask" data-i18n="feedback.ask"></h2>
            <div class="fb-faces" role="group" aria-labelledby="fb-ask">${FEEDBACK_RATINGS.map(face).join('')}</div></div>
          <label class="fb-text"><span id="fb-text-ask"></span><textarea id="fb-text" rows="4" maxlength="${FEEDBACK_TEXT_MAX}"></textarea></label>
          <div id="fb-sender">${settingCard(cardRow({ text: 'feedback.sendAs', nameId: 'l-fb-as', layout: 'wraps', control: '<span id="c-fb-as"></span>' }))}</div>
          <p class="fb-note" id="fb-guest" data-i18n="feedback.noAccount"></p>
          <div id="fb-attached">${sectionHeading('feedback.attached')}${settingCard(
            dataRow('feedback.account', 'fb-account'), dataRow('feedback.match', 'fb-match'), dataRow('feedback.game', 'fb-game'),
            dataRow('feedback.browser', 'fb-browser'), dataRow('feedback.device', 'fb-device'), dataRow('feedback.screen', 'fb-from'))}</div>
          <p class="fb-note" id="fb-hint" data-i18n="feedback.hint"></p>
        </div>
        <p id="fb-status" role="status"></p>
        <div class="actions fb-send"><button type="button" class="primary" id="fb-send"></button><button type="button" class="primary" id="fb-done" data-i18n="screens.common.close"></button></div>
      </div>
      ${closeButton('m-feedback-back', 'screens.common.close')}
    </div>`;

export { FEEDBACK_DEF } from './defs';

export interface FeedbackHandle extends ScreenHandle {
  /** `from`: the screen the player comes from. `rating`: a face the player tapped there. */
  open(from: ScreenId, rating?: FeedbackRating): void;
}
export interface FeedbackPorts { router: Pick<ScreenRouter, 'show'>; home: Pick<HomeReturn, 'to'> }

/** Feedback and bug reports (#3096). The draft lives here, so it outlasts a visit of another screen. */
export function mountFeedback(root: HTMLElement, ctx: FeedbackPorts, port: FeedbackUi): FeedbackHandle {
  const el = insertCard(root, FEEDBACK_DEF.id, HTML);
  const text = $<HTMLTextAreaElement>('fb-text'), send = $<HTMLButtonElement>('fb-send'), done = $<HTMLButtonElement>('fb-done');
  let tab: FeedbackKind = 'feedback', rating: FeedbackRating | null = null, from: ScreenId = 'm-feedback';
  /** The account chosen as the sender; anonymous again as soon as another one is signed in. */
  let sender: string | null = null;
  /** The account the form shows; a bug report goes with it. */
  let account: FeedbackAccount | null = null;
  /** `unseen`: the answer came while another screen was open, so the next visit still shows it. */
  let sending = false, unseen = false, outcome: FeedbackOutcome | null = null;
  /** On the bug tab only. Read when the form opens or changes its tab, not with every key: it reads the stored replays. Sent as shown. */
  let attachment: FeedbackAttachment | null = null;

  const written = (): boolean => text.value.trim() !== '';
  const ready = (): boolean => written() || (tab === 'feedback' && rating !== null);
  function attach(): void { if (!sending) attachment = tab === 'bug' ? port.attachment(from) : null; }
  function edited(): void { outcome = null; draw(); }

  function drawAttachment(): void {
    if (!attachment) return;
    const { tech, match } = attachment, lang = getLang();
    $('fb-account').textContent = account?.name ?? t('feedback.noAccount');
    $('fb-match').textContent = match
      ? `${match.names[0]} ${t('online.status.vs')} ${match.names[1]}, ${new Date(match.createdAt).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })}` : t('feedback.noMatch');
    $('fb-game').textContent = `${tech.version}, ${isLang(tech.lang) ? langLabel(tech.lang) : tech.lang}`;
    $('fb-browser').textContent = tech.browser;
    $('fb-device').textContent = `${t(`feedback.device.${tech.device}`)}, ${tech.screen.replace('x', ' x ')}`;
    const name = SCREEN[tech.from as ScreenId];
    $('fb-from').textContent = name ? t(name) : tech.from;
  }
  function draw(): void {
    if (!sending) account = port.account();
    const sent = outcome === 'sent' || outcome === 'sent-without-replay', closed = !sent && port.closed(), bug = tab === 'bug';
    if (!sending && sender !== account?.id) sender = null;
    tabRow($('fb-tabs'), TABS.map(({ id, label }) => ({ id, label: t(label), controls: 'fb-panel', elId: `fb-tab-${id}` })), tab, id => {
      if (!sending && id !== tab) { tab = id as FeedbackKind; outcome = null; attach(); }
      draw();
    });
    $('fb-panel').setAttribute('aria-labelledby', `fb-tab-${tab}`);
    // A closed form still shows what was written, so the player can copy it.
    const alone = sent || (closed && !written());
    $('fb-form').hidden = alone;
    text.readOnly = closed; $('fb-hint').hidden = closed;
    $('fb-form').inert = sending;
    $('fb-rating').hidden = bug || closed;
    for (const n of FEEDBACK_RATINGS) $(`fb-rate-${n}`).setAttribute('aria-pressed', String(rating === n));
    $('fb-text-ask').textContent = t(bug ? 'feedback.bugAsk' : 'feedback.textAsk');
    $('fb-sender').hidden = bug || closed || !account;
    $('fb-guest').hidden = bug || closed || !!account;
    if (account) choiceStrip<string | null>($('c-fb-as'), [{ value: null, label: t('feedback.anonymous') }, { value: account.id, label: account.name }], sender, v => { sender = v; keepControlFocus(el, edited); }, 'l-fb-as');
    $('fb-attached').hidden = !bug || closed;
    drawAttachment();
    const says = closed ? 'closed' : outcome === 'closed' ? null : outcome;
    $('fb-status').textContent = says ? t(SAYS[says]) : '';
    $('fb-status').classList.toggle('alone', alone);
    send.hidden = sent || closed; done.hidden = !sent;
    send.disabled = !sending && !ready();
    send.setAttribute('aria-disabled', String(sending));   // it keeps the focus while the message is on its way
    send.textContent = t(sending ? 'feedback.sending' : 'feedback.send');
    if (!el.hidden) setCardTitle(t('feedback.title'));
  }
  async function submit(): Promise<void> {
    if (sending || !ready()) return;
    const draft: FeedbackDraft = attachment ? { kind: 'bug', account: account?.id ?? null, text: text.value, attachment } : { kind: 'feedback', account: sender, text: text.value, rating };
    sending = true; outcome = null;
    draw();
    outcome = await port.send(draft);
    sending = false; unseen = el.hidden;
    if (outcome === 'sent' || outcome === 'sent-without-replay') { text.value = ''; rating = null; sender = null; }
    draw();
    if (!done.hidden && !el.hidden) done.focus();
  }

  for (const n of FEEDBACK_RATINGS) $(`fb-rate-${n}`).addEventListener('click', () => { rating = rating === n ? null : n; edited(); });
  text.addEventListener('input', edited);
  send.addEventListener('click', () => { void submit(); });
  $('m-feedback-back').addEventListener('click', () => ctx.home.to('m-step1'));
  done.addEventListener('click', () => $('m-feedback-back').click());
  applyI18n(el);
  return {
    el, def: FEEDBACK_DEF,
    render() { attach(); keepControlFocus(el, draw); },
    open(origin, tapped) {
      from = origin;
      if (tapped && !sending) { tab = 'feedback'; rating = tapped; }
      if (!unseen) outcome = null;
      unseen = false;
      ctx.router.show('m-feedback');
      attach(); draw();
      void port.check().then(() => { if (!el.hidden) keepControlFocus(el, draw); });
    },
  };
}
