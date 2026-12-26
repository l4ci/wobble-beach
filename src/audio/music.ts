import { audio, audioCtx, busOut, gestureSeen, onAudioChange, type Bus } from './context';

/** A looping track the game can play: the menu music (#2315) or the background of an arena (#2880). `gain` is its own loudness, 1 without one. */
export interface MusicTrack { readonly id: string; readonly url: string; readonly gain?: number }

/** "Beach" by Marco Conti (Pixabay), source and licence in `music/README.md`. A URL, not an import: the file is fetched only once wanted. */
export const MENU_TRACK: MusicTrack = { id: 'beach', url: new URL('./music/beach.mp3', import.meta.url).href };

export const MUSIC_FADE_IN_S = 1.5;
export const MUSIC_FADE_OUT_S = 0.6;
/** Crossfade at the loop point: the track's decay blends into its own start, so the loop has no gap and no click. */
export const LOOP_CROSSFADE_S = 1.5;
/** Samples quieter than this at either end are encoder padding or silence, not music (-60 dBFS). */
const SILENCE = 0.001;

/** Where playback starts and where it loops, in seconds of the prepared buffer. */
export interface LoopPoints { start: number; loopStart: number; loopEnd: number }

/**
 * Prepares decoded samples for a seamless loop, in place. Leading and trailing silence (MP3 encoder padding) is cut, then
 * the last `fade` seconds become an equal-power crossfade from the tail into the first seconds of the music. Playback
 * starts at `start`; when it reaches `loopEnd` it jumps to `loopStart`, which continues exactly where the crossfade ends.
 */
export function prepareLoop(channels: readonly Float32Array[], sampleRate: number, fade = LOOP_CROSSFADE_S): LoopPoints {
  const length = channels[0]?.length ?? 0;
  const loud = (i: number): boolean => channels.some(c => Math.abs(c[i]!) > SILENCE);
  let first = 0; while (first < length && !loud(first)) first++;
  let end = length; while (end > first && !loud(end - 1)) end--;
  if (end <= first) return { start: 0, loopStart: 0, loopEnd: length / sampleRate };
  const x = Math.min(Math.round(fade * sampleRate), Math.floor((end - first) / 4));
  for (const c of channels) {
    for (let i = 0; i < x; i++) {
      const w = (i / x) * Math.PI / 2;
      c[end - x + i] = c[end - x + i]! * Math.cos(w) + c[first + i]! * Math.sin(w);
    }
  }
  return { start: first / sampleRate, loopStart: (first + x) / sampleRate, loopEnd: end / sampleRate };
}

/** Position in a looping buffer `elapsed` seconds after starting at `offset`. */
export function loopPosition(points: LoopPoints, offset: number, elapsed: number): number {
  const at = offset + elapsed, span = points.loopEnd - points.loopStart;
  return at < points.loopEnd || span <= 0 ? at : points.loopStart + ((at - points.loopStart) % span);
}

interface Loaded { buffer: AudioBuffer; points: LoopPoints }
interface Playing { track: MusicTrack; source: AudioBufferSourceNode; gain: GainNode; startedAt: number; offset: number; points: LoopPoints }

export interface MusicDeps {
  fetchBytes(url: string): Promise<ArrayBuffer>;
}

/** Where a player sounds: its bus, the volume setting that must be above zero, and its fades in seconds. */
export interface MusicOutput { bus: Bus; volume(): number; fadeIn: number; crossfade: number }
const MENU_OUTPUT: MusicOutput = { bus: 'music', volume: () => audio.musicVolume, fadeIn: MUSIC_FADE_IN_S, crossfade: LOOP_CROSSFADE_S };

/** Fetches a track file; an HTTP error is a failed load like a network error. */
export async function fetchTrack(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`music ${res.status}`);
  return res.arrayBuffer();
}

/**
 * One music player over the shared context. `want(track)` says what the game wants to hear (null: silence); the player
 * plays it only when that is allowed: after the first gesture, with the tab visible, unmuted and at a volume above
 * zero. The first wish fetches and decodes the file; a failed load stays silent and is tried again on the next wish.
 */
export function createMusicPlayer(deps: MusicDeps, output: MusicOutput = MENU_OUTPUT) {
  let wanted: MusicTrack | null = null;
  let hidden = false;
  let playing: Playing | null = null;
  const loads = new Map<string, Promise<Loaded | null>>();
  /** Tracks whose load failed: not fetched again until the wish changes, so an offline menu makes no request per frame. */
  const failed = new Set<string>();
  const ready = new Map<string, Loaded>();
  /** The fetched file (about 3 MB) stays; the decoded samples (about 74 MB at 48 kHz stereo) live only while wanted. */
  const encoded = new Map<string, ArrayBuffer>();
  /** Where each track stopped, so the menus pick up the music where they left it. */
  const resumeAt = new Map<string, number>();
  /** UI-library preview: the next start begins this many seconds before the loop point. */
  let jumpLead: number | null = null;

  const allowed = (): boolean => !hidden && !audio.muted && output.volume() > 0 && gestureSeen();

  function load(track: MusicTrack, ac: AudioContext): void {
    if (loads.has(track.id) || failed.has(track.id)) return;
    const kept = encoded.get(track.id);
    const job = (kept ? Promise.resolve(kept) : deps.fetchBytes(track.url).then(bytes => { encoded.set(track.id, bytes); return bytes; }))
      .then(bytes => ac.decodeAudioData(bytes.slice(0)))   // decoding detaches its input: decode a copy
      .then(buffer => {
        if (wanted?.id !== track.id) { loads.delete(track.id); return null; }   // the wish changed while decoding
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
        const loaded = { buffer, points: prepareLoop(channels, buffer.sampleRate, output.crossfade) };
        ready.set(track.id, loaded);
        sync();
        return loaded;
      })
      .catch(() => { loads.delete(track.id); failed.add(track.id); return null; });
    loads.set(track.id, job);
  }

  function start(track: MusicTrack, ac: AudioContext, loaded: Loaded): void {
    const { buffer, points } = loaded;
    const source = ac.createBufferSource();
    source.buffer = buffer; source.loop = true; source.loopStart = points.loopStart; source.loopEnd = points.loopEnd;
    const gain = ac.createGain(), t0 = ac.currentTime;
    gain.gain.setValueAtTime(0, t0); gain.gain.linearRampToValueAtTime(track.gain ?? 1, t0 + output.fadeIn);
    source.connect(gain).connect(busOut(ac, output.bus));
    const offset = jumpLead !== null ? Math.max(points.start, points.loopEnd - jumpLead) : resumeAt.get(track.id) ?? points.start;
    jumpLead = null;
    source.start(t0, offset);
    playing = { track, source, gain, startedAt: t0, offset, points };
  }

  function stop(fade: number): void {
    const p = playing; if (!p) return;
    playing = null;
    const ac = p.source.context, t0 = ac.currentTime;
    resumeAt.set(p.track.id, loopPosition(p.points, p.offset, t0 - p.startedAt + fade));
    p.gain.gain.cancelScheduledValues(t0);
    p.gain.gain.setValueAtTime(p.gain.gain.value, t0);
    p.gain.gain.linearRampToValueAtTime(0, t0 + fade);
    p.source.stop(t0 + fade);
  }

  function sync(): void {
    const track = allowed() ? wanted : null;
    if (playing && playing.track.id !== track?.id) stop(MUSIC_FADE_OUT_S);
    if (!track || playing) return;
    const ac = audioCtx(); if (!ac) return;
    const loaded = ready.get(track.id);
    if (loaded) start(track, ac, loaded); else load(track, ac);
  }

  onAudioChange(sync);
  return {
    /** What the game wants to hear; cheap to call every frame with the same track. */
    want(track: MusicTrack | null): void {
      if (track?.id === wanted?.id) { if (track && !playing) sync(); return; }
      const left = wanted;
      wanted = track; failed.clear(); sync();
      if (left) { ready.delete(left.id); loads.delete(left.id); }   // a match holds no decoded track (#2348 review)
    },
    /** The tab is hidden: the music pauses and continues where it stopped when the tab shows again. */
    setHidden(h: boolean): void { if (h === hidden) return; hidden = h; sync(); },
    playingTrack(): string | null { return playing?.track.id ?? null; },
    /** Loop points of a decoded track; null until it is loaded. */
    loopOf(id: string): LoopPoints | null { return ready.get(id)?.points ?? null; },
    /** UI library (#2315): restarts the wanted track `lead` seconds before its loop point, so the loop is heard at once. */
    jumpBeforeLoop(lead: number): void { jumpLead = lead; stop(0.05); sync(); },
  };
}
export type MusicPlayer = ReturnType<typeof createMusicPlayer>;
