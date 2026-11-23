import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../../../src/i18n';
import { flagOf } from '../../../src/ui/components/slot';
import { countryName } from '../../../src/data/countries';

afterEach(() => setLang('de'));

describe('flagOf', () => {
  it('names the country it draws', () => {
    expect(flagOf('DE')).toContain('data-icon="flag:DE"');
    expect(flagOf('DE')).toContain(`alt="${countryName('DE')}"`);
  });

  it('names the neutral flag for a code it cannot draw, as the drawing shows', () => {
    const html = flagOf('ZZ');
    expect(html).toContain('data-icon="flag:XX"');
    expect(html).toContain(`alt="${countryName('XX')}"`);
  });
});
