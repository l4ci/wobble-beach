import { describe, expect, it } from 'vitest';
import { STAT_ICON_PATHS } from '../../../src/ui/components/stat-icons';
import { statTile } from '../../../src/ui/components/stat-tile';

describe('stat tile', () => {
  it('uses no emoji and no fixed colours in the icon markup', () => {
    for (const markup of Object.values(STAT_ICON_PATHS)) {
      expect(markup).toMatch(/<(path|circle|rect)/);
      expect(markup).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(markup).not.toMatch(/fill=|stroke=/);
    }
  });
  it('gives the value its length, the icon a chip and the long German label a break', () => {
    const html = statTile('stat', 'smashes', 'smash', '1234', 'Schmetterb\u00E4lle');
    expect(html).toContain('<b style="--n:4">1234</b>');
    expect(html).toMatch(/class="si"><svg[^>]*data-icon="smash"/);
    expect(html).toContain('Schmetter\u00ADb\u00E4lle');
  });
});
