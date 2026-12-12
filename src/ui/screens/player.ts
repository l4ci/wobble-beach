import type { HomeReturn, ScreenRouter } from '../router';
import type { PublicProfilesUi } from '../contracts/public-profile';
import { closeButton } from '../components/close-button';
import { profileCard, type ProfileCardModel } from '../components/profile-card';
import { insertCard, type ScreenHandle } from './types';
import { $ } from '../dom';
import { applyI18n } from '../i18n-dom';
import { t } from '../../i18n';
import { PLAYER_DEF } from './defs';
import { drawProfileWobble } from '../../render/skins/item-image';

const HTML = `<div id="m-player" class="cv" hidden>
  <div id="pl-body"></div>
  ${closeButton('pl-back', 'screens.common.close')}
</div>`;
export { PLAYER_DEF } from './defs';

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface PlayerPorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  publicProfiles?: PublicProfilesUi;
}
export type PlayerHandle = ScreenHandle & {
  /** Shows the screen and reads the profile of `publicId`: `loading` first, then the result. */
  open(publicId: string): void;
  /** The public id on show, or null while the screen is closed. */
  current(): string | null;
};

/**
 * Public player profile (#2325): the profile card of one public id, read without an account, with the player's wobble drawn
 * into the card. The X goes back through
 * history (the leaderboard it was opened from); without an entry to step onto it returns home.
 */
export function mountPlayer(root: HTMLElement, ctx: PlayerPorts): PlayerHandle {
  const el = insertCard(root, PLAYER_DEF.id, HTML);
  const body = $('pl-body');
  let id: string | null = null, model: ProfileCardModel = { state: 'loading' }, shown: string | null = null;
  /** Each read gets a number; a reply that is no longer the newest read (another id, Retry, closed) is dropped. */
  let generation = 0;

  function render(): void {
    applyI18n(el);
    if (!el.hidden) { const title = $('m-title'), text = t('screens.publicProfile.title'); if (title.textContent !== text) title.textContent = text; }
    const html = profileCard(model);
    if (shown === html) return;
    // Retry replaces its own button: keep the focus inside the card (on Retry again, else on the X).
    const hadFocus = el.contains(document.activeElement);
    shown = html; body.innerHTML = html;
    body.querySelector('.pcard-retry')?.addEventListener('click', () => { void load(); });
    // The wobble draws once its parts are loaded (`data-ready` then); a card replaced meanwhile only loses a detached canvas.
    const canvas = body.querySelector<HTMLCanvasElement>('canvas.pcard-look');
    if (canvas && model.state === 'public' && model.profile.look) drawProfileWobble(canvas, model.profile.look).then(() => { canvas.dataset.ready = ''; }, () => {});
    if (hadFocus && !el.contains(document.activeElement)) (body.querySelector<HTMLElement>('.pcard-retry') ?? $('pl-back')).focus();
  }
  async function load(): Promise<void> {
    const want = id;
    if (want === null) return;
    const gen = ++generation;
    model = { state: 'loading' }; render();
    const read = ctx.publicProfiles ? await ctx.publicProfiles.read(want) : { state: 'offline' as const };
    if (gen !== generation) return;
    model = read; render();
  }
  function open(publicId: string): void {
    id = publicId;
    ctx.router.show(PLAYER_DEF.id);
    void load();
  }
  $('pl-back').addEventListener('click', () => { generation++; id = null; ctx.home.to('m-step1'); });
  render();
  return { el, def: PLAYER_DEF, render, open, current: () => (el.hidden ? null : id) };
}
