import scenes from './scenes.json';
import { Kit, loadBed, loadSamples, playBed } from './kit';
import { MOMENTS, scheduleNew, scheduleToday, type SceneEvent } from './moments';
import { BEDS, bedGain, type Arena, type Crowd } from './recipes';

/** Offline render for the measurements (scripts/render.mjs). Same code path as the page, into a buffer. */
const RATE = 48000;
let samples: ReturnType<typeof loadSamples> | null = null;
let seed = 1;
Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };   // repeatable numbers

export interface Job { id: string; style: 'today' | 'new'; arena: Arena; crowd?: Crowd; parts: ('fx' | 'crowd' | 'bed')[]; seed?: number }
async function render(job: Job): Promise<string> {
  seed = job.seed ?? 1;
  const events = (scenes as Record<string, SceneEvent[]>)[job.id] ?? [MOMENTS.find(x => x.id === job.id)?.event ?? { at: 0, kind: 'none' }];
  const length = (events.at(-1)!.at + (job.id in scenes ? 4.5 : job.parts.includes('bed') ? 14 : 6));
  const ctx = new OfflineAudioContext(1, Math.ceil(length * RATE), RATE);
  const bus = (part: 'fx' | 'crowd' | 'bed'): GainNode => { const g = ctx.createGain(); g.gain.value = job.parts.includes(part) ? 1 : 0; g.connect(ctx.destination); return g; };
  const buses = { fx: bus('fx'), crowd: bus('crowd'), bed: bus('bed') };
  const start = 0.1, play = events.filter(e => e.kind !== 'none');
  if (job.style === 'today') scheduleToday(ctx, buses.fx, play, start);
  else {
    const loaded = await (samples ??= loadSamples(ctx));
    if (job.arena !== 'off') await loadBed(ctx, loaded, BEDS[job.arena].sample);
    const kit = new Kit(ctx, loaded, buses, Math.random);
    if (job.arena !== 'off') { const bed = BEDS[job.arena]; playBed(kit, bed.sample, 0, bedGain(bed.moment)); }
    scheduleNew(kit, job.arena, play, start, job.crowd);
  }
  const data = (await ctx.startRendering()).getChannelData(0);
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}
declare global { interface Window { renderSound: typeof render; moments: string[]; scenes: string[] } }
window.renderSound = render; window.moments = MOMENTS.map(x => x.id); window.scenes = Object.keys(scenes);
