import { t } from '../../i18n';
import { PLAYTEST_MOVES, type PlaytestMove, type PlaytestPorts, type PlaytestVotes } from '../contracts/playtest';
import { applyI18n } from '../i18n-dom';
import { boardHtml } from './board';
import { nativeDialog } from './native-dialog';
import { modeScene, paintModeScenes } from './mode-icons';
import { THUMB } from './thumb-icon';

/** Thumb up; CSS turns it for the down button. */

/** Longest comment the server takes. */
export const COMMENT_MAX = 300;

const row = (move: PlaytestMove): string => `<div class="pq-row" role="group" aria-labelledby="pq-${move}">${modeScene(move)}<strong id="pq-${move}" data-i18n="playtest.${move}"></strong>
  <button type="button" class="pq-thumb" data-move="${move}" data-vote="up">${THUMB}</button><button type="button" class="pq-thumb down" data-move="${move}" data-vote="down">${THUMB}</button></div>`;

const HTML = boardHtml({
  id: 'playtest-question', titleKey: 'playtest.ask', size: 'narrow', modal: true,
  body: `<div class="pq-ask"><div class="pq-rows">${PLAYTEST_MOVES.map(row).join('')}</div>
    <label class="pq-comment"><span data-i18n="playtest.comment"></span><textarea id="pq-text" rows="2" maxlength="${COMMENT_MAX}"></textarea></label>
    <p class="pq-note" data-i18n="playtest.stored"></p><p class="pq-error" role="status" data-i18n="playtest.failed" hidden></p></div>
    <p class="pq-thanks" data-i18n="playtest.thanksText" hidden></p>`,
  foot: '<button type="button" id="pq-later" data-i18n="playtest.later"></button><button type="button" class="primary" id="pq-send" data-i18n="playtest.send"></button><button type="button" class="primary" id="pq-ok" data-i18n="screens.common.close" hidden></button>',
});

/** The question after a playtest match (#2982): a thumb per move and a short comment, all optional. Escape and a tap outside close it. */
export function mountPlaytestQuestion(root: HTMLElement, port: NonNullable<PlaytestPorts['feedback']>) {
  root.insertAdjacentHTML('beforeend', HTML);
  const dialog = root.lastElementChild as HTMLDialogElement;
  const $ = <E extends HTMLElement = HTMLElement>(s: string): E => dialog.querySelector<E>(s)!;
  const later = $<HTMLButtonElement>('#pq-later'), send = $<HTMLButtonElement>('#pq-send'), ok = $<HTMLButtonElement>('#pq-ok'), text = $<HTMLTextAreaElement>('#pq-text');
  const modal = nativeDialog(dialog, { dismiss: () => modal.close(), dimTap: true });
  let votes: PlaytestVotes = {}, sent = false;
  function draw(thanks: boolean): void {
    $('.pq-ask').hidden = later.hidden = send.hidden = thanks;
    $('.pq-thanks').hidden = ok.hidden = !thanks;
    $('h1').textContent = t(thanks ? 'playtest.thanks' : 'playtest.ask');
    for (const b of dialog.querySelectorAll<HTMLButtonElement>('.pq-thumb')) {
      const move = b.dataset.move as PlaytestMove, up = b.dataset.vote === 'up';
      b.setAttribute('aria-pressed', String(votes[move] === b.dataset.vote));
      b.setAttribute('aria-label', t(up ? 'playtest.up' : 'playtest.down', { move: t(`playtest.${move}`) }));
    }
    // Sending nothing takes back what the server holds, so it is possible only when there is something.
    // While the votes are switched off the server only deletes.
    const empty = Object.keys(votes).length === 0 && !text.value.trim();
    send.disabled = empty ? !sent : port.offers() !== 'vote';
  }
  dialog.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLButtonElement>('.pq-thumb');
    if (!b) return;
    const move = b.dataset.move as PlaytestMove, vote = b.dataset.vote as 'up' | 'down';
    if (votes[move] === vote) delete votes[move]; else votes[move] = vote;
    draw(false);
  });
  text.addEventListener('input', () => draw(false));
  later.addEventListener('click', () => modal.close());
  ok.addEventListener('click', () => modal.close());
  send.addEventListener('click', () => {
    send.disabled = true; $('.pq-error').hidden = true;
    void port.send({ votes: { ...votes }, comment: text.value.trim() }).then(() => { draw(true); ok.focus(); }, () => { sent = true; draw(false); $('.pq-error').hidden = false; });   // the server may hold it now: an empty answer must go out too
  });
  return {
    /** `byPlayer`: the player asked for it, so an empty answer may also take back an opinion on older numbers (#3065). */
    open(byPlayer = false): void {
      if (dialog.open) return;
      const last = port.last();
      votes = { ...last.votes }; text.value = last.comment; sent = Object.keys(votes).length > 0 || last.comment !== '' || (byPlayer && port.holds());
      applyI18n(dialog); $('.pq-error').hidden = true; draw(false);
      paintModeScenes(dialog, null);
      modal.show($('.pq-thumb'));
    },
  };
}
