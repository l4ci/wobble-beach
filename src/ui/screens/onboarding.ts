import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import type { ColorName } from '../../data/colors';
import type { Device } from '../../storage/types';
import { randomName } from '../../data/names';
import { $, replay } from '../dom';
import { chips, type ChipOption } from '../components/chips';
import { hasDeviceChoice, onDevicePick, profileDeviceOptions } from '../components/device-options';
import { toast } from '../components/toast';
import { colorOptions } from '../components/color-options';
import { insertCard, type ScreenHandle } from './types';
import { renderCountrySelect } from './profile';

const HTML = `<div id="m-onboard" class="cv" hidden>
      <div class="label">Willkommen! Wie sollen wir dich nennen?</div>
      <div class="row prow"><input id="ob-name" maxlength="18" placeholder="Dein Name" spellcheck="false"><button class="chip" id="ob-rnd" title="Zufallsname">🎲</button></div>
      <div class="row"><span class="rl">Farbe</span><span class="chips sw" id="ob-color"></span></div>
      <div class="row" id="ob-devrow"><span class="rl">Eingabe</span><span class="chips" id="ob-dev"></span></div>
      <div class="row"><span class="rl">Land</span><select id="ob-country"></select></div>
      <p style="font-size:12px;opacity:.6;margin:8px 0 0">Dein Profil ist immer Spieler 1. Statistiken und Erfolge werden darauf gezählt. Ein Login kommt später – alles bleibt lokal auf diesem Gerät.</p>
      <div class="actions"><button id="ob-go" class="primary">Los geht's</button></div>
    </div>`;

export const ONBOARDING_DEF: ScreenDef = { id: 'm-onboard', group: 'menu', primary: 'ob-go' };

/** The profile being set up; replaces the old window-global draft. */
export interface OnboardDraft { name: string; color: ColorName; device: Device; country: string }

export interface OnboardingHandle extends ScreenHandle {
  /** Neigung wurde verweigert: ein Entwurf mit „Neigung“ wird zu Touch. */
  demoteTilt(): void;
}

export function mountOnboarding(root: HTMLElement, ctx: UiContext): OnboardingHandle {
  const el = insertCard(root, ONBOARDING_DEF.id, HTML);
  let draft: OnboardDraft | null = null;

  function renderOnboard(): void {
    const d = draft || (draft = { name: randomName(Math.random), color: 'Orange', device: ctx.hasFine ? 'auto' : 'touch', country: 'DE' });
    ($('ob-name') as HTMLInputElement).value = d.name;
    chips($('ob-color'), colorOptions(ctx, null).filter((o): o is ChipOption<ColorName> => o.value !== 'random'), d.color, v => d.color = v);
    $('ob-devrow').style.display = hasDeviceChoice(ctx) ? '' : 'none';
    chips<Device>($('ob-dev'), profileDeviceOptions(ctx), d.device, onDevicePick(ctx, v => d.device = v));
    renderCountrySelect($('ob-country') as HTMLSelectElement, d.country);
  }
  $('ob-rnd').addEventListener('click', () => { draft!.name = randomName(Math.random); ($('ob-name') as HTMLInputElement).value = draft!.name; });
  $('ob-name').addEventListener('input', e => { draft!.name = (e.target as HTMLInputElement).value.trim() || draft!.name; });
  $('ob-country').addEventListener('change', e => { draft!.country = (e.target as HTMLSelectElement).value; });
  $('ob-go').addEventListener('click', () => {
    const profile = ctx.profileActions.createFromDraft(draft!);
    ctx.router.show('m-step1'); ctx.profileActions.refreshButton(); ctx.screens.mainMenu.render(); replay($('m-step1'));   // Kachel-Sperre aufheben
    toast(`Willkommen, ${profile.name}! Dein Profil ist angelegt.`);
  });
  return { el, def: ONBOARDING_DEF, render: renderOnboard, demoteTilt() { if (draft?.device === 'tilt') { draft.device = 'touch'; if (!el.hidden) renderOnboard(); } } };
}
