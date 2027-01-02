import {
  pickTarget, placeAt, screenShape, TOUCH_CONTROLS, TOUCH_SIZE, TOUCH_VISIBILITY,
  type Screen, type ScreenShape, type Target, type TouchControl, type TouchLayout, type TouchPlace,
} from '../../config/touch-layout';
import { CROSS_IDLE, crossRead, type CrossState } from '../../input/cross';
import { controlsIn, covers, putPlace, TOUCH_TABLE } from '../../input/touch-controls';
import { readInsets } from '../../input/touch-places';
import { t, type TextKey } from '../../i18n';
import { toast as notify } from '../components/toast';
import type { TouchEditorUi } from '../contracts/touch-editor';
import { $ } from '../dom';
import { applyI18n } from '../i18n-dom';
import { reactionButtonIcon } from '../components/reaction-hint';
import { CROUCH_ICON } from '../../input/moves';
import { TOUCH_EDITOR_DEF } from './defs';
import { CROSS_ART } from './touch-sticks';
import { insertScreen, type ScreenHandle } from './types';

const NAMES: Record<TouchControl, TextKey> = {
  stick: 'screens.touchEditor.name.stick', cross: 'screens.touchEditor.name.cross', jump: 'screens.touchEditor.name.jump',
  crouch: 'screens.touchEditor.name.crouch', react: 'screens.touchEditor.name.react',
};
/** Reactions stay on their side: the button is no thumb control. */
const MIRRORED: readonly TouchControl[] = ['stick', 'cross', 'jump', 'crouch'];
/** A finger moves this far before a tap becomes a drag. */
const DRAG = 4;
const KNOB_TRAVEL = 40;

/** The copy of a control: its classes in the game, drawn. */
function copyOf(c: TouchControl): string {
  const { css, look, drawnBy } = TOUCH_TABLE[c];
  const content = { stick: '<div class="knob"></div>', cross: CROSS_ART, jump: '', crouch: CROUCH_ICON, react: reactionButtonIcon() }[c];
  return `<div class="te-c ${[...new Set([css, ...look, ...(drawnBy ? [drawnBy] : [])])].join(' ')}" data-te="${c}">${content}</div>`;
}

const html = (): string => `<section id="m-touch" hidden role="dialog" aria-labelledby="te-title">
  <div class="te-layer touch-places">
    ${TOUCH_CONTROLS.map(copyOf).join('\n    ')}
    <div class="te-menu" aria-hidden="true">☰</div>
    <div id="te-tag" aria-hidden="true" hidden></div>
  </div>
  <div class="control-bar te-bar">
    <strong id="te-title" data-i18n="screens.touchEditor.title"></strong>
    <div class="control-bar-buttons">
      <button id="te-cancel" type="button" class="btn" data-i18n="screens.common.cancel"></button>
      <button id="te-reset" type="button" class="btn" data-i18n="screens.touchEditor.reset"></button>
      <button id="te-mirror" type="button" class="btn" data-i18n="screens.touchEditor.mirror"></button>
      <button id="te-try" type="button" class="btn" data-i18n="screens.touchEditor.try"></button>
      <button id="te-done" type="button" class="btn primary" data-i18n="screens.touchEditor.done"></button>
    </div>
    <p id="te-tip" data-i18n="screens.touchEditor.tip"></p>
    <div id="te-tune" hidden>
      <label class="te-slider"><span data-i18n="screens.touchEditor.size"></span><input id="te-size" type="range" min="${TOUCH_SIZE.min}" max="${TOUCH_SIZE.max}" step="5" data-pad-adjust><output id="te-size-value" for="te-size"></output></label>
      <label class="te-slider"><span data-i18n="screens.touchEditor.visibility"></span><input id="te-visibility" type="range" min="${TOUCH_VISIBILITY.min}" max="${TOUCH_VISIBILITY.max}" step="5" data-pad-adjust><output id="te-visibility-value" for="te-visibility"></output></label>
    </div>
  </div>
  <div class="te-trybar"><p data-i18n="screens.touchEditor.tryHint"></p><button id="te-back" type="button" class="btn" data-i18n="screens.touchEditor.back"></button></div>
  <p id="te-toast" role="status"></p>
</section>`;

export interface TouchEditorPorts { touchEditor?: TouchEditorUi }

export interface TouchEditorHandle extends ScreenHandle {
  /** Starts a draft from the saved places; `done` runs after Done or Cancel has closed the editor. */
  open(show: () => void, done: () => void): void;
  /** Closes without saving, from Try as well; `done` runs. Nothing while the editor is closed. */
  close(): void;
}

const copy = (layout: TouchLayout): TouchLayout => {
  const shape = (places: TouchLayout['portrait']): TouchLayout['portrait'] => Object.fromEntries(Object.entries(places).map(([c, p]) => [c, { ...p }]));
  return { landscape: shape(layout.landscape), portrait: shape(layout.portrait) };
};

/**
 * "Arrange controls" (#3247): copies of the touch controls with the game's own classes over the court, so the standard
 * places and looks come from the same style sheets. Done saves a draft of both screen shapes; Cancel drops it.
 */
export function mountTouchEditor(root: HTMLElement, ctx: TouchEditorPorts): TouchEditorHandle {
  const el = insertScreen(root, TOUCH_EDITOR_DEF.id, html());
  const layer = el.querySelector<HTMLElement>('.te-layer')!;
  const copies = Object.fromEntries(TOUCH_CONTROLS.map(c => [c, layer.querySelector<HTMLElement>(`[data-te="${c}"]`)!])) as Record<TouchControl, HTMLElement>;
  const menu = layer.querySelector<HTMLElement>('.te-menu')!;
  const size = $<HTMLInputElement>('te-size'), visibility = $<HTMLInputElement>('te-visibility');
  let draft: TouchLayout = { landscape: {}, portrait: {} };
  let done: (() => void) | null = null;
  let selected: TouchControl | null = null;
  let trying = false;
  let shown: TouchControl[] = [];

  const screen = (): Screen => ({ w: innerWidth, h: innerHeight, inset: readInsets() });
  const places = (): TouchLayout['portrait'] => draft[screenShape(innerWidth, innerHeight)];
  const target = (c: TouchControl): Target<TouchControl> => ({ as: c, shape: TOUCH_TABLE[c].shape, box: copies[c].getBoundingClientRect() });
  const centre = (c: TouchControl): { x: number; y: number } => {
    const box = copies[c].getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  };
  /** Whether this control covers another one or the Menu button, as drawn. */
  const clash = (c: TouchControl): boolean => covers(shown.map(target), menu.getBoundingClientRect(), new Set([c]));

  function draw(): void {
    const view = ctx.touchEditor?.view();
    if (!view) return;
    // Every control some mode may put up stands here, crouch included: the playtest brings it (#3326).
    shown = controlsIn({ cross: view.cross, crouch: true, react: view.react });
    if (selected && !shown.includes(selected)) selected = null;
    const on = screen();
    for (const c of TOUCH_CONTROLS) {
      copies[c].hidden = !shown.includes(c);
      putPlace(copies[c], c, places()[c], () => on);
    }
    mark();
  }

  /** Selection, red for a covered control, the name tag and the two sliders. */
  function mark(): void {
    for (const c of shown) {
      copies[c].classList.toggle('te-sel', c === selected && !trying);
      copies[c].classList.toggle('te-bad', !trying && !el.hidden && clash(c));
    }
    const tag = $('te-tag');
    tag.hidden = !selected || trying;
    $('te-tip').hidden = !!selected;
    $('te-tune').hidden = !selected;
    if (!selected) return;
    const box = copies[selected].getBoundingClientRect(), place = places()[selected];
    tag.textContent = selected === 'crouch' ? `${t(NAMES.crouch)} · ${t('screens.touchEditor.crouchModes')}` : t(NAMES[selected]);
    // Over the control's middle, held inside the screen: the crouch name is long and may stand at an edge.
    const half = tag.offsetWidth / 2;
    tag.style.left = `${Math.max(half, Math.min(innerWidth - half, box.left + box.width / 2))}px`;
    // Above the control; below it at the top edge, where the tag would leave the screen.
    tag.classList.toggle('below', box.top < 30);
    tag.style.top = `${box.top < 30 ? box.bottom : box.top}px`;
    // The tag covers no other control where there is room beside it: it moves off, away from that control.
    for (const c of shown) {
      const other = copies[c].getBoundingClientRect(), own = tag.getBoundingClientRect();
      if (c === selected || own.right <= other.left || own.left >= other.right || own.bottom <= other.top || own.top >= other.bottom) continue;
      const beside = other.left + other.width / 2 > box.left + box.width / 2 ? other.left - 4 - half : other.right + 4 + half;
      tag.style.left = `${Math.max(half, Math.min(innerWidth - half, beside))}px`;
    }
    for (const [input, value] of [[size, place?.s ?? 100], [visibility, place?.o ?? 100]] as const) {
      input.value = String(value);
      input.style.setProperty('--pct', `${(value - Number(input.min)) / (Number(input.max) - Number(input.min)) * 100}%`);
      const label = t('screens.settings.zoomValue', { n: value });
      $(`${input.id}-value`).textContent = label;
      input.setAttribute('aria-valuetext', label);
    }
  }

  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function toast(key: TextKey): void {
    const out = $('te-toast');
    out.textContent = t(key); out.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => out.classList.remove('on'), 2200);
  }

  function restore(c: TouchControl, old: TouchPlace | undefined, shape = screenShape(innerWidth, innerHeight)): void {
    if (old) draft[shape][c] = old; else delete draft[shape][c];
    putPlace(copies[c], c, places()[c], screen);
  }
  /** Moves the selected control, keeping its size and visibility where not given. */
  function place(c: TouchControl, at: { x: number; y: number }, change: { s?: number; o?: number } = {}): void {
    const old = places()[c], on = screen();
    places()[c] = placeAt(c, at.x, at.y, change.s ?? old?.s ?? 100, change.o ?? old?.o ?? 100, on);
    putPlace(copies[c], c, places()[c], () => on);
  }

  // --- Gestures: one finger drags, a second one pinches the selected control ---
  const fingers = new Map<number, { x: number; y: number }>();
  let grab: { dx: number; dy: number; x: number; y: number; shape: ScreenShape; old: TouchPlace | undefined; moved: boolean } | null = null;
  let pinch: { distance: number; s: number } | null = null;
  const spread = (): number => { const [a, b] = [...fingers.values()]; return Math.hypot(a!.x - b!.x, a!.y - b!.y); };

  function endGesture(keep: boolean): void {
    const c = selected, held = grab;
    fingers.clear(); grab = pinch = null;
    el.classList.remove('te-drag');
    if (!c || !held?.moved) return;
    // A turned phone shows the other shape: the gesture is undone in the one where it began.
    if (!keep || held.shape !== screenShape(innerWidth, innerHeight)) restore(c, held.old, held.shape);
    else if (clash(c)) { restore(c, held.old); toast('screens.touchEditor.noSpace'); }
    mark();
  }

  function edit(e: PointerEvent): void {
    if (fingers.size >= 2) return;
    if (!fingers.size) {
      selected = pickTarget(e.clientX, e.clientY, shown.map(target));
      mark();
      if (!selected) return;
      const at = centre(selected), old = places()[selected];
      grab = { dx: at.x - e.clientX, dy: at.y - e.clientY, x: e.clientX, y: e.clientY, shape: screenShape(innerWidth, innerHeight), old: old && { ...old }, moved: false };
    }
    layer.setPointerCapture?.(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) pinch = { distance: Math.max(30, spread()), s: places()[selected!]?.s ?? 100 };
  }

  function drag(e: PointerEvent): void {
    if (!fingers.has(e.pointerId) || !selected || !grab) return;
    // The screen may have turned before its resize event arrived.
    if (grab.shape !== screenShape(innerWidth, innerHeight)) { endGesture(false); return; }
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!pinch && !grab.moved && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) < DRAG) return;
    grab.moved = true;
    el.classList.add('te-drag');
    if (pinch) {
      if (fingers.size < 2) return;
      const s = Math.round(pinch.s * spread() / pinch.distance / 5) * 5;
      place(selected, centre(selected), { s: Math.min(TOUCH_SIZE.max, Math.max(TOUCH_SIZE.min, s)) });
    } else place(selected, { x: e.clientX + grab.dx, y: e.clientY + grab.dy });
    mark();
  }

  // --- Try: the controls answer a finger as in a match, nothing is saved ---
  const held = new Map<number, { c: TouchControl; x: number; cross: CrossState }>();
  function show(c: TouchControl, finger: { x: number; cross: CrossState }, e: PointerEvent): void {
    const node = copies[c];
    node.classList.add('pressed');
    if (c === 'cross') {
      const at = centre(c);
      finger.cross = crossRead(e.clientX - at.x, e.clientY - at.y, (places()[c]?.s ?? 100) / 100, finger.cross);
      for (const [name, on] of [['go-u', finger.cross.up], ['go-d', finger.cross.down], ['go-l', finger.cross.left], ['go-r', finger.cross.right]] as const) node.classList.toggle(name, on);
    } else if (c === 'stick') {
      const knob = node.querySelector<HTMLElement>('.knob')!;
      knob.style.translate = `${Math.max(-KNOB_TRAVEL, Math.min(KNOB_TRAVEL, e.clientX - finger.x))}px 0`;
    }
  }
  function release(id: number): void {
    const finger = held.get(id);
    if (!finger) return;
    held.delete(id);
    const node = copies[finger.c];
    node.classList.remove('pressed', 'go-u', 'go-d', 'go-l', 'go-r');
    const knob = node.querySelector<HTMLElement>('.knob');
    if (knob) knob.style.translate = '';
  }

  layer.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (!trying) { edit(e); return; }
    const c = pickTarget(e.clientX, e.clientY, shown.map(target));
    if (!c) return;
    layer.setPointerCapture?.(e.pointerId);
    const finger = { c, x: centre(c).x, cross: CROSS_IDLE };
    held.set(e.pointerId, finger);
    show(c, finger, e);
  });
  layer.addEventListener('pointermove', e => {
    if (!trying) { drag(e); return; }
    const finger = held.get(e.pointerId);
    if (finger) show(finger.c, finger, e);
  });
  for (const type of ['pointerup', 'pointercancel'] as const) layer.addEventListener(type, e => {
    if (trying) { release(e.pointerId); return; }
    if (!fingers.delete(e.pointerId)) return;
    // The gesture ends with its last finger.
    if (!fingers.size) endGesture(type === 'pointerup');
  });

  size.addEventListener('input', () => {
    if (!selected) return;
    const c = selected, old = places()[c];
    place(c, centre(c), { s: Number(size.value) });
    if (clash(c)) { restore(c, old); toast('screens.touchEditor.noRoom'); }
    mark();
  });
  visibility.addEventListener('input', () => {
    if (!selected) return;
    place(selected, centre(selected), { o: Number(visibility.value) });
    mark();
  });

  function setTrying(on: boolean): void {
    endGesture(false);
    for (const id of [...held.keys()]) release(id);
    trying = on;
    el.classList.toggle('te-trying', on);
    mark();
    $(on ? 'te-back' : 'te-try').focus();
  }
  function finish(save: boolean): void {
    const back = done;
    endGesture(false);
    done = null; selected = null;
    // The player always gets out; a refused write is said, and the arrangement holds for this session.
    if (save && ctx.touchEditor?.save(draft) === false) notify(t('toast.saveFailed'));
    back?.();
  }
  $('te-try').addEventListener('click', () => setTrying(true));
  $('te-back').addEventListener('click', () => setTrying(false));
  // Also Escape and pad Back: while trying they return to the editor.
  $('te-cancel').addEventListener('click', () => { if (trying) setTrying(false); else finish(false); });
  $('te-done').addEventListener('click', () => finish(true));
  $('te-reset').addEventListener('click', () => {
    draft[screenShape(innerWidth, innerHeight)] = {};
    selected = null;
    draw();
    toast('screens.touchEditor.standard');
  });
  $('te-mirror').addEventListener('click', () => {
    selected = null;
    const old = { ...places() }, on = screen();
    // Every control first gets a place from where it is drawn: the others move while one is turned round.
    const turned = shown.filter(c => MIRRORED.includes(c)).map(c => {
      const at = centre(c);
      const now = placeAt(c, at.x, at.y, old[c]?.s ?? 100, old[c]?.o ?? 100, on);
      return [c, { ...now, h: now.h === 'l' ? 'r' as const : 'l' as const }] as const;
    });
    for (const [c, p] of turned) { places()[c] = p; putPlace(copies[c], c, places()[c], () => on); }
    if (shown.some(c => clash(c))) {
      draft[screenShape(innerWidth, innerHeight)] = old;
      draw();
      toast('screens.touchEditor.noMirror');
    } else mark();
  });
  // A turned or resized screen has its own places; a running gesture ends without a change.
  for (const type of ['resize', 'orientationchange']) addEventListener(type, () => {
    if (el.hidden) return;
    endGesture(false);
    selected = null;
    draw();
  });

  function render(): void {
    applyI18n(el);
    draw();
  }
  return {
    el, def: TOUCH_EDITOR_DEF, render,
    close() { if (!el.hidden) finish(false); },
    open(showScreen, then) {
      if (!ctx.touchEditor) return;
      draft = copy(ctx.touchEditor.load());
      done = then; selected = null; trying = false;
      el.classList.remove('te-trying', 'te-drag');
      $('te-toast').classList.remove('on');
      showScreen();
      render();
      $('te-done').focus();
    },
  };
}
