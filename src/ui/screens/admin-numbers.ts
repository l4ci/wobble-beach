import { PLAYTEST_VOTE_MOVES } from '@wobble/shared/protocol';
import { MOVE_NUMBERS, MOVES_STANDARD } from '../../config/moves';
import { getLang, t } from '../../i18n';
import { $, esc } from '../dom';
import { adminNumberKey, adminPlaytestKey } from '../text-keys';
import type { TrialNumbers, TrialPorts } from '../contracts/playtest';
import { mountTrialBar } from './trial-bar';
import { createNumberDraft, NUMBER_FIELDS, showNumber, type NumberField } from './admin-number-fields';

/** The Numbers page of the Playtest tab (#3065): every number of the moves as a slider and a field, and a trial match with the typed ones. */
export const ADMIN_NUMBERS_HTML = `<div id="admin-numbers" hidden>
    <div class="an-cards">${PLAYTEST_VOTE_MOVES.map(m => `<section class="an-card"><h3 data-move-name="${m}"></h3>${NUMBER_FIELDS.filter(f => f.move === m).map(f => `<div class="an-row" data-number="${f.id}">
      <label class="an-name" for="an-${f.id}"></label><small class="an-hint"></small>
      <div class="row range-number"><span class="range-number-controls"><input type="range" min="${MOVE_NUMBERS[f.id].min}" max="${MOVE_NUMBERS[f.id].max}" step="${f.unit.step}"><input type="text" inputmode="decimal" autocomplete="off" id="an-${f.id}" aria-describedby="an-${f.id}-info"><span class="an-unit">${f.unit.sign}</span></span></div>
      <div class="an-foot"><span id="an-${f.id}-info"></span><button class="an-reset" data-i18n="admin.numbers.standard"></button></div></div>`).join('')}</section>`).join('')}</div>
    <div class="an-bar"><p id="admin-numbers-status" role="status" aria-live="polite"></p>
      <button id="admin-numbers-discard" class="btn" data-i18n="admin.numbers.discard"></button>
      <button id="admin-numbers-try" class="btn" data-i18n="admin.numbers.try"></button></div>
    <p class="an-try-hint" data-i18n="admin.numbers.tryHint"></p>
  </div>`;

export function mountAdminNumbers(trial: () => TrialPorts | undefined) {
  const draft = createNumberDraft(MOVES_STANDARD), root = $('admin-numbers');
  const rows = NUMBER_FIELDS.map(f => {
    const row = root.querySelector<HTMLElement>(`[data-number="${f.id}"]`)!, one = <T extends HTMLElement>(s: string): T => row.querySelector<T>(s)!;
    return { f, row, name: one('.an-name'), hint: one('.an-hint'), slider: one<HTMLInputElement>('[type=range]'), field: one<HTMLInputElement>('[type=text]'), info: one('.an-foot span'), reset: one<HTMLButtonElement>('.an-reset') };
  });
  const text = (f: NumberField, raw: number): string => showNumber(f, raw, getLang());
  const unit = (f: NumberField): string => `\u00a0${f.unit.sign}`;
  function renderRow({ f, row, name, hint, slider, field, info, reset }: (typeof rows)[number]): void {
    const { min, max } = MOVE_NUMBERS[f.id], refused = draft.refused(f.id), changed = draft.changed(f.id), label = t(adminNumberKey(f.id));
    row.classList.toggle('new', changed); row.classList.toggle('bad', refused !== undefined);
    name.innerHTML = `${esc(label)}${changed ? ` <span class="an-new">${esc(t('admin.numbers.new'))}</span>` : ''}`;
    hint.textContent = f.hint ? t(`admin.numbers.hint.${f.hint}`) : ''; hint.hidden = !f.hint;
    slider.value = String(draft.draft[f.id]); slider.style.setProperty('--pct', `${(draft.draft[f.id] - min) / (max - min) * 100}%`);
    slider.setAttribute('aria-label', label); slider.setAttribute('aria-valuetext', text(f, draft.draft[f.id]) + unit(f));
    // The field keeps what is typed until the focus leaves it.
    if (document.activeElement !== field) field.value = refused ?? text(f, draft.draft[f.id]);
    field.setAttribute('aria-invalid', String(refused !== undefined));
    const range = { min: text(f, min), max: text(f, max) + unit(f) };
    info.textContent = refused !== undefined ? t('admin.numbers.range', range)
      : [t('admin.numbers.standardIs', { value: text(f, MOVES_STANDARD[f.id]) }), ...(changed ? [t('admin.numbers.nowIs', { value: text(f, draft.now[f.id]) })] : []), `${range.min}–${range.max}`].join(' · ');
    reset.hidden = refused === undefined && draft.draft[f.id] === MOVES_STANDARD[f.id];
    reset.setAttribute('aria-label', `${t('admin.numbers.standard')}: ${label}`);
  }
  function renderBar(): void {
    const { changed, refused } = draft.counts();
    $('admin-numbers-status').textContent = refused ? t('admin.numbers.refused', { count: refused }) : changed ? t('admin.numbers.changed', { count: changed }) : t('admin.numbers.none');
    $('admin-numbers-discard').hidden = !changed;
    $('admin-numbers-try').setAttribute('aria-disabled', String(refused > 0));   // `disabled` would take the keyboard focus away
  }
  function render(): void {
    for (const m of PLAYTEST_VOTE_MOVES) root.querySelector(`[data-move-name="${m}"]`)!.textContent = t(adminPlaytestKey(m));
    rows.forEach(renderRow); renderBar();
  }
  for (const r of rows) {
    const update = (): void => { renderRow(r); renderBar(); };
    r.slider.addEventListener('input', () => { draft.put(r.f.id, r.f.unit.step < 1 ? Math.round(Number(r.slider.value) * 100) / 100 : Number(r.slider.value)); update(); });
    r.field.addEventListener('input', () => { draft.type(r.f, r.field.value); update(); });
    r.field.addEventListener('change', () => { r.field.value = draft.refused(r.f.id) ?? text(r.f, draft.draft[r.f.id]); });
    r.reset.addEventListener('click', () => { draft.toStandard(r.f.id); r.field.focus(); r.field.value = text(r.f, draft.draft[r.f.id]); update(); });
  }
  $('admin-numbers-discard').addEventListener('click', () => { draft.discard(); render(); $('admin-numbers-try').focus(); });   // the pressed button goes away
  let bar = false;
  $('admin-numbers-try').addEventListener('click', () => {
    const ports = trial();
    if (draft.counts().refused || !ports) return;
    const numbers: TrialNumbers = { typed: { ...draft.draft, v: 2 }, now: { ...draft.now, v: 2 }, plays: 'typed' };
    if (!bar) { bar = true; mountTrialBar(ports); }
    ports.start(numbers, () => !root.closest('[hidden]')).catch(() => { $('admin-numbers-status').textContent = t('screens.common.loadFailed'); });
  });
  return {
    /** The player left the trial: the page is as before, with the typed numbers. */
    trialLeft(): void { $('admin-numbers-try').focus(); },
    render, show(on: boolean): void { root.hidden = !on; if (on) render(); } };
}
