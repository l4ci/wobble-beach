import { MAX_VOLUME } from '../../src/config/constants';
import { POINT_SOUND_STYLES, type PointSoundStyle } from '../../src/config/types';
import { audio, setAmbienceVolume, setMusicVolume, setUiVolume, setVolume, unlockAudio, volumeGain } from '../../src/audio/context';
import { RECORDINGS, loadRecordings, recording, type RecordingName } from '../../src/audio/recordings';
import { MENU_TRACK, createMusicPlayer, type MusicDeps } from '../../src/audio/music';
import { SOUNDS, SEQUENCES, backgrounds, sequenceSteps, type SoundEntry } from './sound-catalog';
import panel from './sound-panel.html?raw';
import './sounds.css';

const GROUPS: Record<SoundEntry['group'], string> = {
  ball: 'Ball, wall, net, sand', player: 'Jump and landing', rally: 'Serve and countdown', point: 'Point sounds', end: 'Set and match end sounds', crowd: 'Crowd', background: 'Arena backgrounds',
  ui: 'Menu sounds', reward: 'Reward sounds', scenery: 'Scenery',
};
const byCode = new Map(SOUNDS.map(s => [s.code, s]));
const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

/** The catalog frame and the standalone player use the same controls and audio. */
export function mountSounds(fetchBytes: MusicDeps['fetchBytes'], fetchRecording?: MusicDeps['fetchBytes']): void {
  const root = document.createElement('main');
  root.id = 'sound-library';
  root.lang = 'en';
  root.innerHTML = panel;
  document.body.replaceChildren(root);
  const style = $<HTMLSelectElement>('point-style');
  for (const name of POINT_SOUND_STYLES) style.add(new Option(name, name));
  const currentStyle = () => style.value as PointSoundStyle;
  const timers: number[] = [];
  function cancelSequence(): void {
    timers.forEach(clearTimeout);
    timers.length = 0;
    backgrounds.stop();
  }
  function play(entry: SoundEntry): void {
    entry.play();
    $('last-played').textContent = `Played ${entry.code}`;
  }
  function row(code: string, label: string, detail: string, run: () => void): HTMLLIElement {
    const li = document.createElement('li');
    li.dataset.code = code;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Play';
    button.setAttribute('aria-label', `Play ${label}`);
    button.addEventListener('click', () => { unlockAudio(); cancelSequence(); run(); });
    const text = document.createElement('div'), title = document.createElement('strong');
    const id = document.createElement('code'), when = document.createElement('span');
    title.textContent = label;
    id.textContent = code;
    when.className = 'when';
    when.textContent = detail;
    text.append(title, id, when);
    li.append(button, text);
    return li;
  }
  for (const s of SEQUENCES) {
    $('sequences').append(row(s.id, s.label, s.steps.map(x => x.code).join(', '), () => {
      for (const step of sequenceSteps(s, currentStyle())) {
        timers.push(window.setTimeout(() => play(byCode.get(step.code)!), step.at * 1000));
      }
      $('last-played').textContent = `Sequence ${s.id}`;
    }));
  }
  for (const [group, title] of Object.entries(GROUPS)) {
    const h = document.createElement('h2'), ul = document.createElement('ul');
    h.textContent = title;
    ul.dataset.group = group;
    for (const e of SOUNDS.filter(s => s.group === group)) ul.append(row(e.code, e.label, e.when, () => play(e)));
    $('groups').append(h, ul);
  }
  installFilters();
  for (const [id, value, set] of [
    ['volume', audio.volume, setVolume], ['ambience-volume', audio.ambienceVolume, setAmbienceVolume], ['ui-volume', audio.uiVolume, setUiVolume], ['music-volume', audio.musicVolume, setMusicVolume],
  ] as const) {
    const slider = $<HTMLInputElement>(id);
    slider.max = String(MAX_VOLUME);
    slider.value = String(value);
    const show = () => {
      const gain = id === 'volume' ? `, gain ${volumeGain(slider.valueAsNumber).toFixed(2)}` : '';
      slider.nextElementSibling!.textContent = `${slider.value} / ${MAX_VOLUME}${gain}`;
    };
    show();
    slider.addEventListener('input', () => { set(slider.valueAsNumber); show(); });
  }
  $('volume').addEventListener('change', () => {
    unlockAudio(); cancelSequence(); play(byCode.get(`point.${currentStyle()}`)!);
  });
  installMusic(fetchBytes);
  if (fetchRecording) backgrounds.fetchBytes = fetchRecording;
  // The match sounds play today's synthetic voice (or nothing) until their recordings are there, as in the game.
  void loadRecordings(fetchRecording).then(() => {
    const names = Object.keys(RECORDINGS) as RecordingName[];
    $('recordings-status').textContent = `Recordings: ${names.filter(recording).length} of ${names.length}`;
  });
  window.addEventListener('pagehide', () => { cancelSequence(); backgrounds.stop(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) backgrounds.stop(); });
}

function installFilters(): void {
  const search = $<HTMLInputElement>('sound-search'), group = $<HTMLSelectElement>('sound-group');
  const lists = document.querySelectorAll<HTMLUListElement>('#sound-list ul');
  for (const list of lists) group.add(new Option(list.previousElementSibling!.textContent!, list.dataset.group));
  function filter(): void {
    const term = search.value.toLowerCase().trim();
    let matches = 0;
    for (const list of lists) {
      const heading = list.previousElementSibling as HTMLElement;
      let shown = 0;
      for (const item of list.querySelectorAll('li')) {
        const text = [item.dataset.code, item.lastElementChild!.textContent, heading.textContent].join(' ').toLowerCase();
        item.hidden = !!(group.value && list.dataset.group !== group.value) || !text.includes(term);
        if (!item.hidden) shown++;
      }
      list.hidden = heading.hidden = !shown;
      matches += shown;
    }
    $('sound-count').textContent = matches ? `${matches} of ${SOUNDS.length + SEQUENCES.length}` : 'No matches';
    $('sound-library').scrollTop = 0;
  }
  search.addEventListener('input', filter);
  group.addEventListener('change', filter);
  filter();
}

function installMusic(fetchBytes: MusicDeps['fetchBytes']): void {
  const music = createMusicPlayer({ fetchBytes });
  const status = $('music-status');
  let watch = 0;
  function showMusic(): void {
    window.clearInterval(watch);
    const started = performance.now();
    const tick = () => {
      const loop = music.loopOf(MENU_TRACK.id);
      if (audio.musicVolume === 0) status.textContent = 'Music volume is zero';
      else if (music.playingTrack() && loop) status.textContent = `Playing ${MENU_TRACK.id}, loop ${loop.loopStart.toFixed(2)} s to ${loop.loopEnd.toFixed(2)} s`;
      else if (performance.now() - started > 20000) status.textContent = 'Could not load music. Stop and play again.';
      else { status.textContent = 'Loading'; return; }
      window.clearInterval(watch);
    };
    watch = window.setInterval(tick, 100);
    tick();
  }
  $('music-play').addEventListener('click', () => { unlockAudio(); music.want(MENU_TRACK); showMusic(); });
  $('music-loop').addEventListener('click', () => { unlockAudio(); music.want(MENU_TRACK); music.jumpBeforeLoop(8); showMusic(); });
  $('music-volume').addEventListener('input', () => { if (watch) showMusic(); });
  const stop = () => { window.clearInterval(watch); watch = 0; music.want(null); status.textContent = 'Stopped'; };
  $('music-stop').addEventListener('click', stop);
  window.addEventListener('pagehide', stop);
  document.addEventListener('visibilitychange', () => music.setHidden(document.hidden));
}
