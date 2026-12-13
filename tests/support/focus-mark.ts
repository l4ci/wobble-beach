import type { Locator } from '@playwright/test';

/** The focus mark a control shows now (#2321): `edge` when its border takes the --focus colour, `ring` for an outline, else `none`. */
export type FocusMark = 'edge' | 'ring' | 'none';

export function focusMark(control: Locator): Promise<FocusMark> {
  return control.evaluate((el): FocusMark => {
    const probe = document.createElement('i');
    probe.style.color = 'var(--focus)';
    document.body.append(probe);
    const focus = getComputedStyle(probe).color;
    probe.remove();
    const css = getComputedStyle(el);
    if (css.borderTopStyle !== 'none' && parseFloat(css.borderTopWidth) > 0 && css.borderTopColor === focus) return 'edge';
    return css.outlineStyle === 'none' ? 'none' : 'ring';
  });
}
