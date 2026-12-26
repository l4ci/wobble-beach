/**
 * The recordings the game can play: name → number of takes, files `sounds/<name>-<take>.mp3` (source and licence in
 * `sounds/README.md`). A new sound needs its files and one entry here; the loader stays as it is.
 */
export const RECORDINGS = {
  // The menu sounds, gold and level-up come first: the player hears them before a match.
  tap: 1, tab: 1, cloth: 2, coins: 2, 'marimba-c4': 1, 'glock-c6': 1, 'marimba-c5': 1, belltree: 1,
  hit: 4, smash: 3, net: 3, wall: 3, sand: 3, jump: 4, land: 4,
  tick: 1, 'xylo-c6': 1, 'whistle-short': 1, 'whistle-long': 1,
  'cheer-small': 1, clap: 1, ooh: 1, aah: 1, 'cheer-big': 1,
} as const;
export type RecordingName = keyof typeof RECORDINGS;

/** A decoded take. `start` skips the encoder padding, which browsers cut to different lengths. */
export interface Recording { readonly buffer: AudioBuffer; readonly start: number }

/** Fixed, so decoding needs no gesture and no `AudioContext`; the output device resamples if it runs at another rate. */
const DECODE_RATE = 48000;
const loaded = new Map<RecordingName, readonly Recording[]>();
let loading: Promise<void> | null = null;

/** All takes of a recording, or null while one of them is missing: the caller then plays its synthetic sound. */
export const recording = (name: RecordingName): readonly Recording[] | null => loaded.get(name) ?? null;

/**
 * Fetches and decodes every recording that is not there yet, one name after the other, so the downloads leave room for
 * others and each sound is usable as soon as it arrives. Never rejects: a sound that fails stays out until the next call.
 */
export function loadRecordings(fetchBytes: (url: string) => Promise<ArrayBuffer> = fetchRecording): Promise<void> {
  return loading ??= loadMissing(fetchBytes).finally(() => { loading = null; });
}

async function loadMissing(fetchBytes: (url: string) => Promise<ArrayBuffer>): Promise<void> {
  for (const name of Object.keys(RECORDINGS) as RecordingName[]) {
    if (loaded.has(name)) continue;
    try {
      const decoder = new OfflineAudioContext(1, 1, DECODE_RATE);
      loaded.set(name, await Promise.all(Array.from({ length: RECORDINGS[name] }, async (_, i) => {
        // A URL per file, not an import: nothing is fetched before this call. The template also works in Node tools.
        const buffer = await decoder.decodeAudioData(await fetchBytes(new URL(`./sounds/${name}-${i + 1}.mp3`, import.meta.url).href));
        return { buffer, start: soundStart(buffer.getChannelData(0), buffer.sampleRate) };
      })));
    } catch { /* offline, a removed file or no decoder: the synthetic sound stays */ }
  }
}

export async function fetchRecording(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url, { priority: 'low' });
  if (!res.ok) throw new Error(`recording ${res.status}`);
  return res.arrayBuffer();
}

/** Seconds before the sound begins: half a millisecond before the first sample above 3 % of the peak. */
function soundStart(data: Float32Array, rate: number): number {
  let peak = 0;
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  return Math.max(0, data.findIndex(v => Math.abs(v) > peak * 0.03) / rate - 0.0005);
}
