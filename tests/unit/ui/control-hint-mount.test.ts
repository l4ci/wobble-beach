import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountControlHint } from '../../../src/ui/screens/control-hint';
import { fakeDom } from './fake-dom';
import { DEFAULT_BINDINGS, cloneBindings } from '../../../src/config/bindings';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n: () => {} }));

afterEach(() => vi.unstubAllGlobals());

describe('control hint mount', () => {
  it('mounts as the #ctrlhint element and toggles its mode classes', () => {
    const d = fakeDom();
    const hint = mountControlHint();
    expect(hint.el).toBe(d.get('ctrlhint'));
    hint.setGamepad(true); hint.setTilt(true); hint.setTouchJump('stick'); hint.setTouchLayout(true);
    for (const c of ['pad', 'tilt', 'tj-stick', 'fixedctl']) expect(hint.el.classList.contains(c)).toBe(true);
    hint.setGamepad(false); hint.setTouchJump('button');
    expect(hint.el.classList.contains('pad')).toBe(false);
    expect(hint.el.classList.contains('tj-stick')).toBe(false);
  });
  it('writes the chosen device legend into the key boxes and restores the generic one on null', () => {
    const d = fakeDom();
    const hint = mountControlHint();
    const left = d.get('hintL .kbonly');
    hint.setSelectedDevice('wasd', DEFAULT_BINDINGS);
    expect(left.innerHTML).toContain('>A<');
    expect(hint.el.classList.contains('dev-kb')).toBe(true);
    hint.setSelectedDevice('touch', DEFAULT_BINDINGS);
    expect(hint.el.classList.contains('dev-touch')).toBe(true);
    expect(hint.el.classList.contains('dev-kb')).toBe(false);
  });
  it('rebuilds the generic legend and the pad jump box from the bindings on every call', () => {
    const d = fakeDom();
    const hint = mountControlHint();
    const b = cloneBindings(DEFAULT_BINDINGS);
    b.arrows.left = 'KeyJ'; b.pad.jump = 2;
    hint.setSelectedDevice(null, b);
    expect(d.get('hintL .kbonly').innerHTML).toContain('<div class="key">J</div>');
    expect(d.get('hintR .padonly').innerHTML).toContain(' X</div>');
    expect(hint.el.classList.contains('dev-kb')).toBe(false);
    hint.setSelectedDevice(null, DEFAULT_BINDINGS);
    expect(d.get('hintL .kbonly').innerHTML).toContain('<div class="key">←</div>');
    expect(d.get('hintR .padonly').innerHTML).toContain(' A</div>');
  });
  it('two people: one legend per side with the controls of that side, the boxes return on null (#2645)', () => {
    const d = fakeDom();
    const hint = mountControlHint();
    hint.setSides(['wasd', 'gamepad'], DEFAULT_BINDINGS);
    expect(hint.el.classList.contains('two')).toBe(true);
    expect(d.get('hintP1').innerHTML).toContain('<div class="key">A</div><div class="key">D</div>');
    expect(d.get('hintP1').innerHTML).not.toMatch(/←|menu\.ctrl\.hold|stickPad/);
    expect(d.get('hintP2').innerHTML).toContain('menu.ctrl.stickPad');
    expect(d.get('hintP2').innerHTML).not.toMatch(/>A<\/div><div class="key">D</);
    expect(d.get('hintP1').hidden).toBe(false);
    expect(d.get('hintP2').hidden).toBe(false);
    // A side nobody steers here has no legend.
    hint.setSides(['arrows', null], DEFAULT_BINDINGS);
    expect(d.get('hintP1').innerHTML).toContain('←');
    expect(d.get('hintP2').innerHTML).toBe('');
    expect(d.get('hintP2').hidden).toBe(true);
    hint.setSides(null, DEFAULT_BINDINGS);
    expect(hint.el.classList.contains('two')).toBe(false);
    expect(d.get('hintP1').hidden).toBe(true);
    expect(d.get('hintP1').innerHTML).toBe('');
  });
  it('passes the court zoom of the match to the layout', () => {
    fakeDom();
    const hint = mountControlHint();
    hint.setCourtZoom(0.75);
    expect((hint.el.style as unknown as Record<string, string>)['--court-zoom']).toBe('0.75');
  });
  it('flash shows the hint and hides it for bot-vs-bot', () => {
    const d = fakeDom();
    vi.useFakeTimers();
    const hint = mountControlHint();
    hint.flash(true);
    expect(hint.el.style.display).toBe('');
    vi.advanceTimersByTime(3000);
    expect(hint.el.classList.contains('off')).toBe(true);
    hint.flash(false);
    expect(hint.el.style.display).toBe('none');
    vi.useRealTimers();
    expect(d.get('ctrlhint')).toBe(hint.el);
  });
  it('holds the hint of a first match past the 3 s until its release, then fades it (#2160)', () => {
    fakeDom();
    vi.useFakeTimers();
    const hint = mountControlHint();
    let touched = false;
    hint.flash(true, () => touched);
    expect(hint.el.classList.contains('held')).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(hint.el.classList.contains('off')).toBe(false);
    touched = true;
    vi.advanceTimersByTime(500);
    expect(hint.el.classList.contains('off')).toBe(true);
    // The next ordinary match flashes for 3 s again, without the first-match look.
    hint.flash(true);
    expect(hint.el.classList.contains('held')).toBe(false);
    vi.advanceTimersByTime(3000);
    expect(hint.el.classList.contains('off')).toBe(true);
    vi.useRealTimers();
  });
  it('a new start drops the release check of the held hint before it', () => {
    fakeDom();
    vi.useFakeTimers();
    const hint = mountControlHint();
    let released = false;
    hint.flash(true, () => released);
    hint.flash(true, () => false);
    released = true;
    vi.advanceTimersByTime(60_000);
    expect(hint.el.classList.contains('off')).toBe(false);
    vi.useRealTimers();
  });
  it('reports that it shows until it has faded, so the other hints can wait (#3158)', () => {
    fakeDom();
    vi.useFakeTimers();
    const hint = mountControlHint();
    expect(hint.showing()).toBe(false);
    hint.flash(true);
    expect(hint.showing()).toBe(true);
    vi.advanceTimersByTime(3000);
    // Still fading: a hint at the same place would cover it.
    expect(hint.el.classList.contains('off')).toBe(true);
    expect(hint.showing()).toBe(true);
    vi.advanceTimersByTime(400);
    expect(hint.showing()).toBe(false);
    let touched = false;
    hint.flash(true, () => touched);
    vi.advanceTimersByTime(60_000);
    expect(hint.showing()).toBe(true);
    touched = true;
    vi.advanceTimersByTime(500);
    expect(hint.showing()).toBe(false);
    // Bot against bot shows no hint, so nothing waits, not even after a hint that was cut short.
    hint.flash(true);
    hint.flash(false);
    expect(hint.showing()).toBe(false);
    vi.useRealTimers();
  });
});
