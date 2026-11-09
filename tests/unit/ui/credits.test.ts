import { afterEach, expect, it, vi } from 'vitest';
import { mountCredits, type CreditsPorts } from '../../../src/ui/screens/credits';
import { stubDom } from '../../support/dom-stub';

afterEach(() => vi.unstubAllGlobals());
function ports(profile: CreditsPorts['session']['profile'], stats: CreditsPorts['session']['stats'] = {}) {
  const show = vi.fn(), secret = vi.fn();
  const ctx: CreditsPorts = { router: { show }, actions: { secret }, session: { profile, stats } };
  return { ctx, show, secret };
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
  expect(p.show).toHaveBeenCalledWith('m-step1');
  expect(d.get('m-title').textContent).toBe('Wobble Beach');
});
