import { PLAYTEST_VOTE_MOVES, type MoveNumbers, type PlaytestSet } from '@wobble/shared/protocol';
import type { AdminPlaytestNumbers } from '@wobble/shared';
import { isMovesRules, MOVE_NUMBERS, MOVES_STANDARD } from '../../config/moves';
import { getLang, t } from '../../i18n';
import { $, esc } from '../dom';
import { adminNumberKey, adminPlaytestKey } from '../text-keys';
import type { AdminUi } from '../contracts/admin';
import type { TrialNumbers, TrialPorts } from '../contracts/playtest';
import { voteThumb } from '../components/thumb-icon';
import { mountTrialBar } from './trial-bar';
import { createNumberDraft, NUMBER_FIELDS, showNumber, type NumberField } from './admin-number-fields';

/** The Numbers page of the Playtest tab (#3065): every number of the moves as a slider and a field, and a trial match with the typed ones. */
export const ADMIN_NUMBERS_HTML = `<div class="an-cards">${PLAYTEST_VOTE_MOVES.map(m => `<section class="an-card"><h3 data-move-name="${m}"></h3>${NUMBER_FIELDS.filter(f => f.move === m).map(f => `<div class="an-row" data-number="${f.id}">
      <label class="an-name" for="an-${f.id}"></label><small class="an-hint"></small>
      <div class="row range-number"><span class="range-number-controls"><input type="range" min="${MOVE_NUMBERS[f.id].min}" max="${MOVE_NUMBERS[f.id].max}" step="${f.unit.step}"><input type="text" inputmode="decimal" autocomplete="off" id="an-${f.id}" aria-describedby="an-${f.id}-info"><span class="an-unit">${f.unit.sign}</span></span></div>
      <div class="an-foot"><span id="an-${f.id}-info"></span><button class="an-reset" data-i18n="admin.numbers.standard"></button></div></div>`).join('')}</section>`).join('')}</div>
    <div class="an-bar"><p id="admin-numbers-status" role="status" aria-live="polite"></p>
      <button id="admin-numbers-discard" class="btn" data-i18n="admin.numbers.discard"></button>
      <button id="admin-numbers-all" class="btn" data-i18n="admin.numbers.allStandard"></button>
      <button id="admin-numbers-try" class="btn" data-i18n="admin.numbers.try"></button>
      <button id="admin-numbers-save" class="btn primary" data-i18n="admin.numbers.save"></button></div>
    <p class="an-try-hint" data-i18n="admin.numbers.tryHint"></p>
    <h3 id="admin-numbers-history-name" data-i18n="admin.numbers.history"></h3>
    <ol id="admin-numbers-history" class="an-history" aria-labelledby="admin-numbers-history-name"></ol>`;

/** Numbers of a set as this version of the game knows them; null for a set it cannot play. */
const playable = (numbers: PlaytestSet['numbers']): MoveNumbers | null => isMovesRules(numbers) ? numbers as unknown as MoveNumbers : null;
const setName = (set: number | null): string => set === null ? t('admin.numbers.version1') : t('admin.numbers.set', { set });

/** The changes, newest first, each with what the players said about its set; then the sets nobody changed to. A set that came back shows its votes once. */
export function numberHistory(p: AdminPlaytestNumbers): string {
  const shown = new Set<number | null>(), thumbs = (v: { up: number; down: number }): string => `${voteThumb('up', String(v.up))}${voteThumb('down', String(v.down))}`;
  const result = (set: number | null): string => {
    if (shown.has(set)) return '';
    shown.add(set);
    const r = p.sets.find(s => s.set === set), votes = r ? PLAYTEST_VOTE_MOVES.reduce((n, m) => n + r.moves[m].up + r.moves[m].down, 0) : 0;
    return `<p class="an-result">${votes ? PLAYTEST_VOTE_MOVES.map(m => `<span>${esc(t(adminPlaytestKey(m)))} ${thumbs(r!.moves[m])}</span>`).join('') : `<span>${esc(t('admin.playtest.empty'))}</span>`}<span>${esc(t('admin.numbers.matches', { count: r ? r.matches.bot + r.matches.online : 0 }))}</span></p>`;
  };
  const row = (set: number | null, active: boolean, lines: string[], load: string): string => `<li data-set="${set ?? 0}"><div><p class="an-set">${esc(setName(set))}${active ? ` <span class="an-new">${esc(t('admin.numbers.active'))}</span>` : ''}</p>${lines.map(l => `<p>${esc(l)}</p>`).join('')}</div>${load}${result(set)}</li>`;
  const changes = p.log.map((l, i) => {
    const numbers = playable(l.numbers), older = p.log[i + 1], before = older ? playable(older.numbers) : MOVES_STANDARD, active = i === 0 && l.set === p.active.no;
    const text = (f: NumberField, raw: number): string => showNumber(f, raw, getLang());
    const diff = !numbers || !before ? [] : NUMBER_FIELDS.filter(f => numbers[f.id] !== before[f.id]).map(f => `${t(adminNumberKey(f.id))}: ${text(f, before[f.id])} → ${text(f, numbers[f.id])}\u00a0${f.unit.sign}`);
    const standard = !!numbers && NUMBER_FIELDS.every(f => numbers[f.id] === MOVES_STANDARD[f.id]);
    const who = [l.name ?? l.accountId ?? t('admin.numbers.deletedAccount'), new Date(l.at).toLocaleString(getLang(), { dateStyle: 'medium', timeStyle: 'short' })].join(' · ');
    return row(l.set, active, [who, ...(standard ? [t('admin.numbers.standardSet')] : diff)], !active && numbers ? `<button class="btn" data-load="${i}" aria-label="${esc(`${t('admin.numbers.load')}: ${setName(l.set)}`)}">${esc(t('admin.numbers.load'))}</button>` : '');
  });
  const rest = p.sets.filter(s => !p.log.some(l => l.set === s.set)).map(s => row(s.set, s.set === p.active.no, [], ''));
  return [...changes, ...rest].join('');
}

/** `admin`: the active numbers and the way to save. The page works without them too, for a trial with the standard numbers. */
export function mountAdminNumbers(admin: () => AdminUi | undefined, trial: () => TrialPorts | undefined) {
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
  let data: AdminPlaytestNumbers | null = null, note: { text: () => string; bad: boolean } | null = null, saving = false;
  /** The active set as far as the page can change it: known, and one this version can play. */
  const active = (): AdminPlaytestNumbers['active'] | null => data && playable(data.active.numbers) ? data.active : null;
  const canSave = (): boolean => { const { changed, refused } = draft.counts(); return changed > 0 && refused === 0 && !saving && active() !== null; };
  /** Without the active set nothing can be saved, and the page says why. */
  const missing = (): string | null => {
    if (active()) return null;
    const status = admin()?.view.playtestNumbersStatus;
    return t(status === 'loading' || status === 'idle' ? 'admin.numbers.loading' : status === 'rate-limited' ? 'admin.rate-limited' : 'admin.numbers.error');
  };
  function renderBar(): void {
    const { changed, refused } = draft.counts();
    $('admin-numbers-status').classList.toggle('bad', !!note?.bad);
    $('admin-numbers-status').textContent = saving ? t('admin.numbers.saving') : note ? note.text() : missing() ?? (refused ? t('admin.numbers.refused', { count: refused }) : changed ? t('admin.numbers.changed', { count: changed }) : t('admin.numbers.none'));
    $('admin-numbers-discard').hidden = !changed; $('admin-numbers-all').hidden = draft.isStandard();
    $('admin-numbers-save').setAttribute('aria-disabled', String(!canSave()));
    $('admin-numbers-try').setAttribute('aria-disabled', String(refused > 0));   // `disabled` would take the keyboard focus away
  }
  function render(): void {
    const next = admin()?.view.playtestNumbers ?? null;
    if (next !== data) {
      data = next;
      const now = active();
      if (now) draft.load(playable(now.numbers)!);
    }
    $('admin-numbers-history').innerHTML = data ? numberHistory(data) : '';
    $('admin-numbers-history-name').hidden = !data;
    for (const m of PLAYTEST_VOTE_MOVES) root.querySelector(`[data-move-name="${m}"]`)!.textContent = t(adminPlaytestKey(m));
    rows.forEach(renderRow); renderBar();
  }
  for (const r of rows) {
    const update = (): void => { note = null; renderRow(r); renderBar(); };
    r.slider.addEventListener('input', () => { draft.put(r.f.id, r.f.unit.step < 1 ? Math.round(Number(r.slider.value) * 100) / 100 : Number(r.slider.value)); update(); });
    r.field.addEventListener('input', () => { draft.type(r.f, r.field.value); update(); });
    r.field.addEventListener('change', () => { r.field.value = draft.refused(r.f.id) ?? text(r.f, draft.draft[r.f.id]); });
    r.reset.addEventListener('click', () => { draft.toStandard(r.f.id); r.field.focus(); r.field.value = text(r.f, draft.draft[r.f.id]); update(); });
  }
  // The pressed button goes away, so the focus moves on.
  $('admin-numbers-discard').addEventListener('click', () => { note = null; draft.discard(); render(); $('admin-numbers-try').focus(); });
  $('admin-numbers-all').addEventListener('click', () => { note = null; draft.fill(MOVES_STANDARD); render(); $('admin-numbers-save').focus(); });
  $('admin-numbers-history').addEventListener('click', e => {
    const at = (e.target as Element).closest<HTMLElement>('[data-load]')?.dataset.load, numbers = at === undefined ? null : playable(data!.log[Number(at)]!.numbers);
    if (!numbers) return;
    note = null; draft.fill(numbers); render(); $('admin-numbers-save').focus();
  });
  $('admin-numbers-save').addEventListener('click', () => {
    const ui = admin(), from = active();
    if (!ui || !from || !canSave()) return;
    saving = true; note = null; renderBar();
    void ui.savePlaytestNumbers({ ...draft.draft, v: 2 }, from.no).then(how => {
      saving = false;
      const no = ui.view.playtestNumbers?.active.no ?? 0;
      note = how === 'saved' ? { bad: false, text: () => t('admin.numbers.saved', { set: no }) } : { bad: true, text: () => t(how === 'conflict' ? 'admin.numbers.conflict' : how === 'rate-limited' ? 'admin.numbers.limited' : 'admin.numbers.failed') };
      if (how === 'conflict') void ui.loadPlaytestNumbers();   // the typed numbers stay, the next save starts from the set of the other admin
      render();
    });
  });
  let bar = false;
  $('admin-numbers-try').addEventListener('click', () => {
    const ports = trial();
    if (draft.counts().refused || !ports) return;
    const numbers: TrialNumbers = { typed: { ...draft.draft, v: 2 }, now: { ...draft.now, v: 2 }, plays: 'typed' };
    if (!bar) { bar = true; mountTrialBar(ports); }
    const say = (key: 'admin.numbers.busy' | 'screens.common.loadFailed'): void => { note = { bad: true, text: () => t(key) }; renderBar(); };
    ports.start(numbers, () => !root.closest('[hidden]')).then(how => { if (how === 'busy') say('admin.numbers.busy'); }, () => { say('screens.common.loadFailed'); });
  });
  return {
    /** The player left the trial: the page is as before, with the typed numbers. */
    trialLeft(): void { $('admin-numbers-try').focus(); },
    render, show(on: boolean): void { root.hidden = !on; if (on) render(); } };
}
