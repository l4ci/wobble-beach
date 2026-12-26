import { afterEach, expect, it, vi } from 'vitest';
import { mountCredits, type CreditsPorts } from '../../../src/ui/screens/credits';
import { stubDom } from '../../support/dom-stub';
import { t } from '../../../src/i18n';

afterEach(() => vi.unstubAllGlobals());
function ports(profile: CreditsPorts['session']['profile'], stats: CreditsPorts['session']['stats'] = {}) {
  const show = vi.fn(), secret = vi.fn(), to = vi.fn();
  const ctx: CreditsPorts = { router: { show }, home: { to }, actions: { secret }, session: { profile, stats } };
  return { ctx, show, secret, to };
}
const profile = { id: 'p1' } as NonNullable<CreditsPorts['session']['profile']>;

it('open shows the card and bumps the hidden counter once per profile', () => {
  const d = stubDom(), p = ports(profile);
  mountCredits(d.root, p.ctx).open();
  expect(p.show).toHaveBeenCalledWith('m-credits');
  expect(p.secret).toHaveBeenCalledWith('credits');
});
it('does not bump the counter again once seen, or without a profile', () => {
  const d = stubDom(), seen = ports(profile, { p1: { secret: { credits: 1 } } as never }), none = ports(null);
  mountCredits(d.root, seen.ctx).open(); mountCredits(d.root, none.ctx).open();
  expect(seen.secret).not.toHaveBeenCalled(); expect(none.secret).not.toHaveBeenCalled();
});
it('close returns to the menu start card', () => {
  const d = stubDom(), p = ports(null);
  mountCredits(d.root, p.ctx);
  d.get('m-credits-back').fire('click');
  expect(p.to).toHaveBeenCalledExactlyOnceWith('m-step1');
});
// #2405: every outside link in the credits has the Homage look, a bold name and a link icon after it.
it.each([
  ['m-credits-dev', [['Volker', 'https://volkerotto.net', 'screens.credits.linkVolker'], ['rota', 'https://github.com/l4ci/rota', 'screens.credits.linkRota']]],
  ['m-credits-music', [['Marco Conti', 'https://pixabay.com/users/velariomusic-54515099/', 'screens.credits.linkConti'], ['Pixabay', 'https://pixabay.com/music/', 'screens.credits.linkPixabay']]],
  ['m-credits-sounds', [['Football Austria vs. Sweden', 'https://commons.wikimedia.org/wiki/File:WWS_FootballAustriavs.Sweden.ogg', 'screens.credits.linkCrowd'], ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/', 'screens.credits.linkCcBy']]],
] as const)('%s shows bold names, each followed by a link icon to the same address', (id, links) => {
  const d = stubDom();
  mountCredits(d.root, ports(null).ctx);
  const html = d.get(id).innerHTML;
  for (const [name, href, label] of links) {
    expect(t(label)).not.toBe(label);
    expect(html).toContain(`<b>${name}</b><a class="link-icon" href="${href}" target="_blank" rel="noopener noreferrer" aria-label="${t(label)}">`);
  }
  expect(html.replace(/<a class="link-icon"/g, '')).not.toContain('<a ');
});
