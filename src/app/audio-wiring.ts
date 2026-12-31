import { installAudioUnlock } from '../audio/unlock';
import { uiSound } from '../audio/ui-sounds';
import { createMusicPlayer, fetchTrack, MENU_TRACK, type MusicPlayer } from '../audio/music';
import { createAmbience } from '../audio/ambience';
import { setAudioHidden } from '../audio/context';
import { crowd } from '../audio/crowd';
import { fetchRecording } from '../audio/recordings';
import { matchLiveness } from '../game/match-liveness';
import type { Session } from '../game/state';
import { createAmbienceWatch, createCrowdWatch } from './match-audio';

/**
 * What a press sounds on (#2299): native buttons and their ARIA stand-ins, links. A new button gets the sound without code.
 * Text fields, sliders and the canvas are no presses: typing, dragging and play stay silent, and so do focus moves and
 * scrolling, which fire no click.
 */
export const PRESSABLE = 'button, [role="button"], [role="switch"], [role="tab"], [role="option"], [role="menuitem"], a[href], summary';

/** Test builds play the backgrounds only with `?wbsounds=1`, like the recordings (`bootstrap.ts`), so the suites fetch none. */
const backgroundsWanted = (): boolean => !(typeof __WB_DEBUG_HOOK__ !== 'undefined' && __WB_DEBUG_HOOK__) || new URLSearchParams(location.search).has('wbsounds');

export interface AudioWiring {
  /** Once per tick, after the match: the menus want the menu track, a match wants silence (#2315); crowd and background stay with their match (#2878, #2880). */
  frame(): void;
  readonly music: MusicPlayer;
}

/** The page-wide audio listeners: unlock on the first gesture (#2304), the press sound (#2299), the menu music (#2315), the crowd (#2878), the arena background (#2880). */
export function wireAudio(doc: Document, session: Session, onlineOpen: () => boolean): AudioWiring {
  installAudioUnlock(doc);
  doc.addEventListener('click', e => { if (e.target instanceof Element && e.target.closest(PRESSABLE)) uiSound('tap'); }, true);
  // Modal dialogs (offers, questions, boards) open and close through their `open` attribute, whoever calls showModal (#2299).
  new MutationObserver(records => {
    for (const r of records) if (r.target instanceof HTMLDialogElement && (r.oldValue === null) === r.target.open) uiSound(r.target.open ? 'open' : 'close');
  }).observe(doc.documentElement, { subtree: true, attributes: true, attributeFilter: ['open'], attributeOldValue: true });
  const music = createMusicPlayer({ fetchBytes: fetchTrack }), ambience = createAmbience({ fetchBytes: fetchRecording });
  // A hidden tab draws no frame, so the crowd stops here and not in `frame`.
  // The context first: on return the players can start again only once it is no longer paused (#3170).
  const followTab = (): void => { setAudioHidden(doc.hidden, onlineOpen); music.setHidden(doc.hidden); ambience.setHidden(doc.hidden); if (doc.hidden) crowd.stop(); };
  doc.addEventListener('visibilitychange', followTab);
  followTab();
  const watchCrowd = createCrowdWatch(session, crowd), watchAmbience = backgroundsWanted() ? createAmbienceWatch(session, ambience) : null;
  return { music, frame(): void {
    const liveness = matchLiveness(session);
    watchCrowd(liveness); watchAmbience?.(liveness); music.want(liveness.present || session.replayPlayer?.live ? null : MENU_TRACK);
  } };
}

