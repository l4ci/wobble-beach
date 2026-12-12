import { installAudioUnlock } from '../audio/unlock';
import { uiSound } from '../audio/ui-sounds';
import { createMusicPlayer, fetchTrack, MENU_TRACK, type MusicPlayer } from '../audio/music';
import { matchLiveness, type LivenessSource } from '../game/match-liveness';

/**
 * What a press sounds on (#2299): native buttons and their ARIA stand-ins, links. A new button gets the sound without code.
 * Text fields, sliders and the canvas are no presses: typing, dragging and play stay silent, and so do focus moves and
 * scrolling, which fire no click.
 */
export const PRESSABLE = 'button, [role="button"], [role="switch"], [role="tab"], [role="option"], [role="menuitem"], a[href], summary';

export interface AudioWiring {
  /** Once per tick: the menus want the menu track, a match wants silence (#2315). */
  frame(): void;
  readonly music: MusicPlayer;
}

/** The page-wide audio listeners: unlock on the first gesture (#2304), the press sound (#2299), the menu music (#2315). */
export function wireAudio(doc: Document, session: LivenessSource): AudioWiring {
  installAudioUnlock(doc);
  doc.addEventListener('click', e => { if (e.target instanceof Element && e.target.closest(PRESSABLE)) uiSound('tap'); }, true);
  // Modal dialogs (offers, questions, boards) open and close through their `open` attribute, whoever calls showModal (#2299).
  new MutationObserver(records => {
    for (const r of records) if (r.target instanceof HTMLDialogElement && (r.oldValue === null) === r.target.open) uiSound(r.target.open ? 'open' : 'close');
  }).observe(doc.documentElement, { subtree: true, attributes: true, attributeFilter: ['open'], attributeOldValue: true });
  const music = createMusicPlayer({ fetchBytes: fetchTrack });
  doc.addEventListener('visibilitychange', () => music.setHidden(doc.hidden));
  music.setHidden(doc.hidden);
  return { music, frame(): void { music.want(matchLiveness(session).present ? null : MENU_TRACK); } };
}

