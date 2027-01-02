import type { Locator } from '@playwright/test';

/**
 * The focus mark a control shows now (#2321): `edge` when its border takes the --focus colour (a tab: its inner edge; a
 * wardrobe tile button: the tile's border; a signpost board: the drawn edge of its plank;
 * a season flag: the edge of its cloth), `ring` for an outline, else `none`.
 */
export type FocusMark = 'edge' | 'ring' | 'none';

export function focusMark(control: Locator): Promise<FocusMark> {
  return control.evaluate((el): FocusMark => {
    const probe = document.createElement('i');
    probe.style.color = 'var(--focus)';
    document.body.append(probe);
    const focus = getComputedStyle(probe).color;
    probe.remove();
    const bordered = (node: Element): boolean => {
      const css = getComputedStyle(node);
      return css.borderTopStyle !== 'none' && parseFloat(css.borderTopWidth) > 0 && css.borderTopColor === focus;
    };
    const css = getComputedStyle(el);
    const plank = el.querySelector('.sign-edge');
    if (plank && getComputedStyle(plank).stroke === focus) return 'edge';
    if (el.matches('.week-flag') && getComputedStyle(el, '::before').backgroundColor === focus) return 'edge';
    if (bordered(el) || css.boxShadow.includes(focus) || (el.matches('.inv-tile > .inv-main') && bordered(el.parentElement!))) return 'edge';
    return css.outlineStyle === 'none' || parseFloat(css.outlineWidth) === 0 ? 'none' : 'ring';
  });
}
