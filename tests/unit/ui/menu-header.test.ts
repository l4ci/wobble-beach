import { describe, expect, it } from 'vitest';
import { menuHeader } from '../../../src/ui/components/menu-header';

describe('menuHeader', () => {
  it('renders a top-left Back pill labelled "Back" before the title', () => {
    const html = menuHeader({ backId: 'x-back', titleId: 'x-title', title: 'screens.title.settings' });
    expect(html).toContain('id="x-back" class="back btn"');
    expect(html).toContain('data-i18n="screens.common.back"');
    expect(html).toContain('id="x-title" class="mtitle" data-i18n="screens.title.settings"');
    expect(html.indexOf('x-back')).toBeLessThan(html.indexOf('x-title'));
  });
  it('leaves the title empty for screens that fill it themselves', () => {
    expect(menuHeader({ backId: 'a', titleId: 'b' })).toContain('id="b" class="mtitle"></h2>');
  });
  it('omits the heading when the card has its own', () => {
    expect(menuHeader({ backId: 'a' })).not.toContain('<h2');
  });
});
