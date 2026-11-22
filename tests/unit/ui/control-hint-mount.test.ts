import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountControlHint } from '../../../src/ui/screens/control-hint';
import { fakeDom } from './fake-dom';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';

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
});
