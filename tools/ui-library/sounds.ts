import { MAX_VOLUME } from '../../src/config/constants';
import { POINT_SOUND_STYLES, type PointSoundStyle } from '../../src/config/types';
import { audio, setMusicVolume, setUiVolume, setVolume, unlockAudio, volumeGain } from '../../src/audio/context';
import { MENU_TRACK, createMusicPlayer, fetchTrack } from '../../src/audio/music';
import { SOUNDS, SEQUENCES, sequenceSteps, type SoundEntry } from './sound-catalog';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const byCode = new Map(SOUNDS.map(s => [s.code, s]));
let style: PointSoundStyle = 'whistle';
let timers: number[] = [];
const announce = (text: string): void => { $('last-played').textContent = text; };

function playEntry(e: SoundEntry): void { e.play(); announce(`Played ${e.code}`); }

function playSequence(id: string): void {
  timers.forEach(clearTimeout); timers = [];
  const seq = SEQUENCES.find(s => s.id === id);
  if (!seq) return;
  for (const step of sequenceSteps(seq, style)) {
    const entry = byCode.get(step.code);
    if (entry) timers.push(window.setTimeout(() => playEntry(entry), step.at * 1000));
  }
  announce(`Sequence ${seq.id}`);
}

function row(button: HTMLButtonElement, code: string, text: string): HTMLLIElement {
  const li = document.createElement('li'), c = document.createElement('code'), d = document.createElement('span');
  c.textContent = code; d.className = 'when'; d.textContent = text; li.dataset.code = code;
  li.append(button, c, d);
  return li;
}
const playButton = (label: string, onClick: () => void): HTMLButtonElement => {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = `Play`; b.setAttribute('aria-label', `Play ${label}`); b.addEventListener('click', onClick); return b;
};

const GROUPS: Record<SoundEntry['group'], string> = { ball: 'Ball, wall, net', rally: 'Serve and countdown', point: 'Point sounds', end: 'Set and match end sounds', ui: 'Menu sounds', reward: 'Reward sounds', scenery: 'Scenery' };
for (const [group, title] of Object.entries(GROUPS)) {
  const h = document.createElement('h2'), ul = document.createElement('ul');
  h.textContent = title; ul.dataset.group = group;
  for (const e of SOUNDS.filter(s => s.group === group)) ul.append(row(playButton(e.label, () => playEntry(e)), e.code, `${e.label}: ${e.when}`));
  $('groups').append(h, ul);
}
for (const s of SEQUENCES) $('sequences').append(row(playButton(s.label, () => playSequence(s.id)), s.id, `${s.label}: ${s.steps.map(x => x.code).join(', ')}`));

const select = $<HTMLSelectElement>('point-style');
for (const s of POINT_SOUND_STYLES) select.add(new Option(s, s));
select.addEventListener('change', () => { style = select.value as PointSoundStyle; });

const volume = $<HTMLInputElement>('volume');
volume.max = String(MAX_VOLUME);
const showVolume = (): void => { $('volume-readout').textContent = `${audio.volume} / ${MAX_VOLUME}, gain ${volumeGain(audio.volume).toFixed(2)}`; };
volume.value = String(audio.volume); showVolume();
volume.addEventListener('input', () => { setVolume(Number(volume.value)); showVolume(); });
volume.addEventListener('change', () => playEntry(byCode.get(`point.${style}`)!));   // like the settings screen: letting go previews at the new level

for (const [id, set] of [['ui-volume', setUiVolume], ['music-volume', setMusicVolume]] as const) {
  const slider = $<HTMLInputElement>(id);
  slider.value = String(id === 'ui-volume' ? audio.uiVolume : audio.musicVolume);
  slider.addEventListener('input', () => set(Number(slider.value)));
}

// Menu music (#2315): the game's own player; the buttons are the first gesture that lets it start.
const music = createMusicPlayer({ fetchBytes: fetchTrack });
const status = $('music-status');
let watch = 0;
/** Shows the player's state until it plays: loading, then the loop points it found. */
function showMusic(): void {
  window.clearInterval(watch);
  const tick = (): void => {
    const loop = music.loopOf(MENU_TRACK.id);
    status.textContent = music.playingTrack() && loop ? `Playing ${MENU_TRACK.id}, loop ${loop.loopStart.toFixed(2)} s to ${loop.loopEnd.toFixed(2)} s` : music.playingTrack() ? 'Playing' : 'Loading';
    if (music.playingTrack() && loop) window.clearInterval(watch);
  };
  tick(); watch = window.setInterval(tick, 100);
}
$('music-play').addEventListener('click', () => { unlockAudio(); music.want(MENU_TRACK); showMusic(); });
$('music-loop').addEventListener('click', () => { unlockAudio(); music.want(MENU_TRACK); music.jumpBeforeLoop(8); showMusic(); });
$('music-stop').addEventListener('click', () => { window.clearInterval(watch); music.want(null); status.textContent = 'Stopped'; });
