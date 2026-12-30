import type { UiActions } from '../context';
import { formatTicks as replayTime } from '../../config/display-format';
import type { ReplayViewerUi } from '../contracts/replay';
import { $ } from '../dom';
import { applyI18n } from '../i18n-dom';
import { t } from '../../i18n';
import { isPublicId } from '@wobble/shared/protocol';
import { icon } from '../components/icon';
import { closeButton } from '../components/close-button';
import { registry as achievementIcons } from '../../render/icons/achievement-registry';
import { insertScreen, type ScreenHandle } from './types';
import { CONTROL_BAR_HOST, controlBarHtml } from '../components/control-bar';
import { REPLAY_VIEWER_DEF } from './defs';

export { REPLAY_VIEWER_DEF } from './defs';
const HTML = `<section id="m-replay-viewer" class="${CONTROL_BAR_HOST}" hidden data-i18n-aria-label="screens.replayViewer.title">
  ${controlBarHtml({
    buttons: `<button id="replay-backward" class="btn" data-i18n="screens.replayViewer.backward"></button>
      <button id="replay-toggle" class="btn primary"></button>
      <button id="replay-forward" class="btn" data-i18n="screens.replayViewer.forward"></button>
      <div id="replay-timeline" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0" data-i18n-aria-label="screens.replayViewer.timeline">
        <div id="replay-progress"></div><div id="replay-marks"></div><span id="replay-thumb"></span>
      </div>
      <output id="replay-time"></output>
      <button id="replay-hide" class="btn" aria-keyshortcuts="H" data-i18n-aria-label="screens.replayViewer.hideControls"><span aria-hidden="true">⌄</span></button>`,
    close: closeButton('replay-close', 'screens.common.back'),
    footer: '<p id="replay-players" class="replay-players" hidden></p><p id="replay-loading" role="status" hidden data-i18n="screens.replayViewer.loading"></p>',
  })}
  <button id="replay-show" class="btn" hidden aria-keyshortcuts="H" data-i18n-aria-label="screens.replayViewer.showControls">${icon('achievement:film', achievementIcons)}</button>
</section>`;
/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface ReplayViewerPorts {
  actions: Pick<UiActions, 'openReplays'>;
  replayViewer?: ReplayViewerUi;
}

export function mountReplayViewer(root: HTMLElement, ctx: ReplayViewerPorts): ScreenHandle {
  const el = insertScreen(root, REPLAY_VIEWER_DEF.id, HTML);
  const playback = ctx.replayViewer!, timeline = $('replay-timeline');
  let hold: ReturnType<typeof setInterval> | undefined;
  let delay: ReturnType<typeof setTimeout> | undefined;
  let heldButton: HTMLElement | null = null;
  let repeated = false, dragging = false;
  let marksDoc: unknown, playersDoc: unknown;
  const bar = el.querySelector<HTMLElement>('.control-bar')!;
  let controlsHidden = false;
  function setControlsHidden(hidden: boolean, focus = false): void {
    cancelHold(); heldButton = null; dragging = false;
    controlsHidden = hidden; bar.hidden = hidden; $('replay-show').hidden = !hidden;
    if (focus) $(hidden ? 'replay-show' : 'replay-hide').focus({ preventScroll: true });
  }
  $('replay-hide').addEventListener('click', () => setControlsHidden(true, true));
  $('replay-show').addEventListener('click', () => setControlsHidden(false, true));
  // Visibility belongs to this visit, including Back/URL navigation and reopening the same document.
  new MutationObserver(() => setControlsHidden(false)).observe(el, { attributes: true, attributeFilter: ['hidden'] });
  setControlsHidden(false);
  function cancelHold(): void { clearTimeout(delay); clearInterval(hold); delay = undefined; hold = undefined; }
  function jump(direction: number): void { if (el.hidden) { cancelHold(); return; } playback.step(direction * 300); render(); }
  function toggle(): void { playback.toggle(); render(); }
  function render(): void {
    const p = playback.view;
    applyI18n(el, true);
    $('replay-hide').title = `${t('screens.replayViewer.hideControls')} (H)`;
    $('replay-show').title = `${t('screens.replayViewer.showControls')} (H)`;
    const toggleLabel = t(p.playing ? 'screens.replayViewer.pause' : 'screens.replayViewer.play');
    if ($('replay-toggle').textContent !== toggleLabel) $('replay-toggle').textContent = toggleLabel;
    $('replay-toggle').setAttribute('aria-pressed', String(p.playing));
    $('replay-time').textContent = `${replayTime(p.tick)} / ${replayTime(p.length)}`;
    timeline.setAttribute('aria-valuemax', String(p.length)); timeline.setAttribute('aria-valuenow', String(p.tick));
    timeline.setAttribute('aria-valuetext', `${replayTime(p.tick)} / ${replayTime(p.length)}`);
    const percent = p.length ? p.tick / p.length * 100 : 0;
    $('replay-progress').style.width = `${percent}%`; $('replay-thumb').style.left = `${percent}%`;
    $('replay-loading').hidden = !p.loading;
    for (const id of ['replay-toggle', 'replay-backward', 'replay-forward']) $<HTMLButtonElement>(id).disabled = p.loading;
    if (playersDoc !== p.doc) { playersDoc = p.doc; renderPlayers(p.doc); }
    if (marksDoc !== p.doc) {
      marksDoc = p.doc;
      const marks = $('replay-marks'); marks.replaceChildren();
      for (const mark of p.doc?.marks ?? []) {
        const icon = document.createElement('span'); icon.className = 'replay-mark'; icon.textContent = '●';
        icon.style.left = `${p.length ? mark.tick / p.length * 100 : 0}%`;
        icon.style.color = p.doc!.colors[mark.side][0];
        icon.setAttribute('data-side', String(mark.side));
        const label = `${p.doc!.names[mark.side]} · ${replayTime(mark.tick)} · ${mark.score.join(' : ')}`;
        icon.title = label; icon.setAttribute('aria-label', label); marks.append(icon);
      }
    }
  }
  /**
   * The player names of a replay recorded with public ids (#2365): a name with a well-formed id links to its public profile,
   * the other stays text. A replay without ids shows no row. Following a link pauses playback, so Back finds it where it was.
   */
  function renderPlayers(doc: ReplayViewerUi['view']['doc']): void {
    const row = $('replay-players'), ids = doc?.publicIds;
    row.replaceChildren();
    row.hidden = !doc || !ids || !ids.some(id => isPublicId(id));
    if (row.hidden || !doc || !ids) return;
    ([0, 1] as const).forEach(side => {
      if (side === 1) { const dot = document.createElement('span'); dot.textContent = ' · '; dot.setAttribute('aria-hidden', 'true'); row.append(dot); }
      const id = ids[side], link = isPublicId(id);
      const name = document.createElement(link ? 'a' : 'span');
      name.className = 'replay-player'; name.textContent = doc.names[side];
      if (link) { name.setAttribute('href', `#/p/${id}`); name.addEventListener('click', () => { cancelHold(); playback.pause(); }); }
      row.append(name);
    });
  }
  $('replay-toggle').addEventListener('click', toggle);
  for (const [id, direction] of [['replay-backward', -1], ['replay-forward', 1]] as const) {
    const button = $(id);
    button.addEventListener('pointerdown', e => {
      if (e.button !== 0 || playback.view.loading) return;
      cancelHold(); heldButton = button; repeated = false;
      button.setPointerCapture(e.pointerId);
      delay = setTimeout(() => { repeated = true; jump(direction); hold = setInterval(() => jump(direction), 100); }, 350);
    });
    button.addEventListener('pointerup', cancelHold);
    button.addEventListener('pointercancel', () => { cancelHold(); heldButton = null; });
    button.addEventListener('lostpointercapture', cancelHold);
    button.addEventListener('click', () => { if (heldButton !== button || !repeated) jump(direction); heldButton = null; repeated = false; });
  }
  function scrub(e: PointerEvent): void {
    if (playback.view.loading) return;
    const rect = timeline.getBoundingClientRect();
    if (rect.width) playback.seek(Math.round(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * playback.view.length));
    render();
  }
  timeline.addEventListener('pointerdown', e => { if (e.button !== 0) return; dragging = true; timeline.setPointerCapture(e.pointerId); scrub(e); });
  timeline.addEventListener('pointermove', e => { if (dragging) scrub(e); });
  timeline.addEventListener('pointerup', e => { if (dragging) scrub(e); dragging = false; });
  timeline.addEventListener('pointercancel', () => { dragging = false; });
  timeline.addEventListener('lostpointercapture', () => { dragging = false; });
  $('replay-close').addEventListener('click', () => { const back = playback.back; cancelHold(); playback.close(); if (back) back(); else ctx.actions.openReplays('replays'); });
  // Capture before the global game/menu keyboard adapter; prevent native Space from double-clicking a focused button.
  window.addEventListener('keydown', e => {
    if (el.hidden) return;
    if (e.code === 'KeyH' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) setControlsHidden(!controlsHidden, true);
      return;
    }
    if (!['Space', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.code)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (playback.view.loading) return;
    if (e.code === 'Space') { if (!e.repeat) toggle(); }
    else if (e.code === 'Home') { playback.seek(0); render(); }
    else if (e.code === 'End') { playback.seek(playback.view.length); render(); }
    else jump(e.code === 'ArrowLeft' ? -1 : 1);
  }, true);
  window.addEventListener('blur', () => { cancelHold(); heldButton = null; dragging = false; playback.pause(); render(); });
  render();
  return { el, def: REPLAY_VIEWER_DEF, render };
}
