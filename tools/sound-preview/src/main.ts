import './page.css';
import credits from './credits.json';
import layers from './layers.json';
import measured from './measured.json';
import scenes from './scenes.json';
import { ARENAS, type Arena as GameArena } from '../../../src/config/arenas';
import { paintArenaPicture } from '../../../src/render/arenas/index';
import { Kit, loadBed, loadSamples, playBed, type Samples } from './kit';
import { MOMENTS, scheduleNew, scheduleToday, type SceneEvent } from './moments';
import { BEDS, bedGain, type Arena, type Crowd } from './recipes';

declare const __SOUND_SIZES__: Record<string, number>;
type Part = 'fx' | 'crowd' | 'bed';
type Style = 'today' | 'new';
const $ = (id: string): HTMLElement => document.getElementById(id)!;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props); node.append(...children); return node;
}

// ---- Sound: nothing plays before a click; the recordings are only decoded in advance. ----
const START: Record<Part, number> = { bed: 60, crowd: 60, fx: 80 };
const volume = { ...START };
let arena: Arena = 'jungle';
let crowdSize: Crowd = 'small';
const NAMES: Record<GameArena, string> = { beach: 'Beach', city: 'City', stadium: 'Stadium', jungle: 'Jungle', snow: 'Snow Mountain', canyon: 'Canyon', lake: 'Lantern Lake', moon: 'Moon Base', cove: 'Coral Cove' };
let ctx: AudioContext | null = null;
let samples: Samples | null = null;
const ready = loadSamples(new OfflineAudioContext(1, 1, 48000)).then(s => { samples = s; void fetchBed(); document.documentElement.dataset['ready'] = ''; });
/** Loads the background of the chosen arena, and no other. */
async function fetchBed(): Promise<void> { if (samples && arena !== 'off') await loadBed(new OfflineAudioContext(1, 1, 48000), samples, BEDS[arena].sample); }
/** The slider's start position is the measured level; the scale is quadratic, as in the game's settings. */
const gainOf = (part: Part): number => (volume[part] / START[part]) ** 2;

interface Playing { button: HTMLButtonElement; buses: Record<Part, GainNode>; stop: () => void }
let playing: Playing | null = null;
let turn = 0;
function stop(): void { turn++; playing?.stop(); playing = null; }

interface Request { button: HTMLButtonElement; events: readonly SceneEvent[]; style: Style; length: number; bed: boolean; crowd?: Arena; onFrame?: (seconds: number) => void }
/** Plays one list of events; resolves true when it ran to its end, false when something else stopped it. */
async function play({ button, events, style, length, bed, crowd = arena, onFrame }: Request): Promise<boolean> {
  stop();
  const mine = turn;
  ctx ??= new AudioContext();
  await Promise.all([ready, ctx.resume()]);
  if (bed) await fetchBed();
  if (mine !== turn) return false;
  const audio = ctx, out = audio.createGain(); out.connect(audio.destination);
  const bus = (part: Part): GainNode => { const g = audio.createGain(); g.gain.value = gainOf(part); g.connect(out); return g; };
  const buses = { fx: bus('fx'), crowd: bus('crowd'), bed: bus('bed') }, start = audio.currentTime + 0.08;
  let stopBed: ((when: number) => void) | null = null;
  if (style === 'today') scheduleToday(audio, buses.fx, events, start);
  else {
    const kit = new Kit(audio, samples!, buses);
    if (bed && arena !== 'off') stopBed = playBed(kit, BEDS[arena].sample, start - 0.05, bedGain(BEDS[arena].moment));
    scheduleNew(kit, crowd, events, start, crowdSize);
  }
  button.classList.add('on'); button.setAttribute('aria-pressed', 'true');
  return new Promise(resolve => {
    let frame = 0;
    const finish = (complete: boolean): void => {
      cancelAnimationFrame(frame); clearTimeout(timer);
      button.classList.remove('on'); button.setAttribute('aria-pressed', 'false'); onFrame?.(-1);
      const now = audio.currentTime;
      if (complete) stopBed?.(now);
      else { out.gain.setValueAtTime(1, now); out.gain.linearRampToValueAtTime(0, now + 0.04); }
      setTimeout(() => { out.disconnect(); }, 900);
      resolve(complete);
    };
    const timer = Number.isFinite(length) ? setTimeout(() => { if (playing === me) playing = null; finish(true); }, (length + 0.1) * 1000) : undefined;
    const me: Playing = { button, buses, stop: () => finish(false) };
    playing = me;
    const tick = (): void => { onFrame?.(audio.currentTime - start); frame = requestAnimationFrame(tick); };
    if (onFrame) tick();
  });
}
/** A second press on a playing button stops it. */
const press = (button: HTMLButtonElement, go: () => unknown): void => { button.setAttribute('aria-pressed', 'false'); button.addEventListener('click', () => { if (button.classList.contains('on')) stop(); else void go(); }); };

// ---- Scenes ----
const COLORS: Record<string, string> = { hit: '#d9482b', wall: '#c58a1b', net: '#c58a1b', sand: '#8a6d3b', jump: '#9fb9b4', land: '#9fb9b4' };
function track(events: readonly SceneEvent[], length: number): { node: HTMLCanvasElement; draw: (seconds: number) => void } {
  const node = el('canvas', { className: 'track', width: 1600, height: 110 }), g = node.getContext('2d')!;
  node.setAttribute('aria-hidden', 'true');
  const x = (t: number): number => 16 + t / length * (node.width - 32);
  const draw = (seconds: number): void => {
    const wide = Math.round(node.clientWidth * 110 / (node.clientHeight || 1));
    if (wide && node.width !== wide) node.width = wide;   // the dots stay round at every page width
    g.clearRect(0, 0, node.width, 110);
    for (const e of events) {
      const size = e.smash ? 17 : e.kind === 'hit' ? 12 : e.kind === 'jump' || e.kind === 'land' ? 5 : 8;
      g.globalAlpha = seconds >= 0 && e.at > seconds ? 0.35 : 1;
      g.fillStyle = COLORS[e.kind] ?? '#147d86'; g.beginPath(); g.arc(x(e.at), e.side === undefined ? 55 : e.side ? 80 : 30, size, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
    if (seconds >= 0) { g.fillStyle = '#17323a'; g.fillRect(x(Math.min(seconds, length)) - 2, 0, 4, 110); }
  };
  new ResizeObserver(() => draw(-1)).observe(node);
  return { node, draw };
}
const allScenes = scenes as Record<string, SceneEvent[]>;
function scene(id: string, title: string, what: string, tail: number): HTMLElement[] {
  const events = allScenes[id]!, length = events.at(-1)!.at + tail, line = track(events, length);
  const button = (style: Style, text: string): HTMLButtonElement => { const b = el('button', { className: style, textContent: text }); b.dataset['play'] = `${id}.${style}`; return b; };
  const old = button('today', 'Today'), fresh = button('new', 'New'), both = el('button', { className: 'both', textContent: 'Today, then new' });
  const go = (style: Style): Promise<boolean> => play({ button: style === 'today' ? old : fresh, events, style, length, bed: id !== 'menu' && id !== 'six', onFrame: line.draw });
  press(old, () => go('today')); press(fresh, () => go('new'));
  both.addEventListener('click', () => void go('today').then(done => (done ? go('new') : false)));
  return [el('h3', { textContent: title }), el('p', { className: 'what', textContent: what }), el('div', { className: 'pair' }, old, fresh), line.node, both];
}
$('hero').append(...scene('long', 'Long rally', '13 hits, 7 smashes, one point. Both play the same events.', 2.6));
$('scenes').append(...([
  ['normal', 'Normal rally', 'Countdown, serve, 8 hits, one point.', 2.6], ['matchPoint', 'Match point and win', 'The crowd waits for 3 seconds (silent today), a short rally, the match ends.', 5.4],
  ['menu', 'Menu visit', 'Open, change tabs, buy and wear an item, one error, gold.', 0.8], ['six', 'Six equal hits', 'Listen for the machine effect.', 0.6],
] as const).map(([id, title, what, tail]) => el('div', { className: 'card' }, ...scene(id, title, what, tail))));

// ---- The new part: six arenas and the crowd ----
const WHAT: Partial<Record<GameArena, string>> = {
  jungle: 'Birds, insects, a waterfall.', snow: 'Wind in the firs, a thin cold whistle.', canyon: 'Dry wind, desert crickets, a far raven.',
  lake: 'Small waves, frogs at dusk, a wind chime.', moon: 'The hum of the base, three radio blips, far singing ice.', cove: 'A calm bay, two far gulls.',
};
const beds = new Map<GameArena, HTMLButtonElement>();
/** One place for the choice: the cards, the switch below and the scenes all follow it. */
function choose(next: Arena): void {
  if (next !== arena) stop();
  arena = next;
  void fetchBed();
  for (const input of document.querySelectorAll<HTMLInputElement>('input[name=arena]')) input.checked = input.value === arena;
  for (const [id, button] of beds) button.classList.toggle('chosen', id === arena);
  bedOnly.disabled = arena === 'off';
  $('here').textContent = arena === 'off' ? 'No background' : NAMES[arena];
}
const playBedOnly = (button: HTMLButtonElement): Promise<boolean> => play({ button, events: [], style: 'new', length: Infinity, bed: true });
const bedOnly = el('button', { textContent: 'Play background only' });
press(bedOnly, () => playBedOnly(bedOnly));
$('cards').append(...ARENAS.filter(id => WHAT[id]).map(id => {
  const picture = el('canvas', { width: 480, height: 288 }), button = el('button', { className: 'arena-card' }, picture, el('b', { textContent: NAMES[id] }), el('small', { textContent: WHAT[id] }));
  if (id === 'moon') button.append(el('span', { className: 'tag', textContent: 'Synthetic layer' }));
  picture.setAttribute('aria-hidden', 'true'); button.dataset['bed'] = id;
  paintArenaPicture(picture, id, 'noon');
  press(button, () => { choose(id); return playBedOnly(button); });
  beds.set(id, button);
  return button;
}));
$('crowd').append(el('b', { textContent: 'Crowd' }), ...(['small', 'big'] as const).map(size => {
  const input = el('input', { type: 'radio', name: 'crowd', value: size, checked: size === crowdSize });
  input.addEventListener('change', () => { stop(); crowdSize = size; });
  return el('label', {}, input, el('span', { textContent: size === 'small' ? 'Small crowd' : 'Big crowd' }));
}));
$('try').append(...([['long', 'Long rally', allScenes['long']!, 2.6], ['point', 'Point', [{ at: 0.6, kind: 'point' }], 2.8], ['matchPoint', 'Match point and win', allScenes['matchPoint']!, 5.4]] as [string, string, SceneEvent[], number][]).map(([id, text, events, tail]) => {
  const button = el('button', { className: 'new', textContent: text });
  button.dataset['try'] = id;
  press(button, () => play({ button, events, style: 'new', length: events.at(-1)!.at + tail, bed: true, crowd: arena === 'off' ? 'beach' : arena }));
  return button;
}));

// ---- Mix ----
$('arena').append(el('b', { textContent: 'Background' }), ...(['off', ...ARENAS] as const).map(name => {
  const input = el('input', { type: 'radio', name: 'arena', value: name });
  input.addEventListener('change', () => { const live = playing?.button === bedOnly; choose(name); if (live && name !== 'off') bedOnly.click(); });
  return el('label', {}, input, el('span', { textContent: name === 'off' ? 'Off' : NAMES[name] }));
}), bedOnly);
choose(arena);
$('sliders').append(...([['bed', 'Background'], ['crowd', 'Crowd'], ['fx', 'Effects']] as const).map(([part, text]) => {
  const input = el('input', { type: 'range', min: '0', max: '100', value: String(START[part]), id: `volume-${part}` });
  input.addEventListener('input', () => { volume[part] = Number(input.value); if (playing) playing.buses[part].gain.value = gainOf(part); });
  return el('label', {}, `${text} volume`, input);
}));

// ---- Single sounds ----
const LONG: Record<string, number> = { matchWon: 5.4, matchLost: 3.6, setEnd: 3.2, crowdRise: 3.2, point: 2.4, levelUp: 1.8 };
for (const group of [...new Set(MOMENTS.map(x => x.group))]) {
  $('moments').append(el('div', { className: 'group' }, el('h3', { textContent: group }), ...MOMENTS.filter(x => x.group === group).map(moment => {
    const button = (style: Style, text: string): HTMLButtonElement => {
      const b = el('button', { className: style, textContent: text, ariaLabel: `${moment.label}: ${text}` }); b.dataset['play'] = `${moment.id}.${style}`;
      press(b, () => play({ button: b, events: [moment.event], style, length: LONG[moment.id] ?? 0.7, bed: false, crowd: moment.group === 'Crowd' && arena === 'off' ? 'beach' : arena }));
      return b;
    };
    const old = button('today', moment.silent ? 'Silent today' : 'Today'); old.disabled = !!moment.silent;
    return el('div', { className: 'row' }, el('div', {}, el('b', { textContent: moment.label }), ' ', ...(moment.synthetic ? [el('span', { className: 'tag', textContent: 'Synthetic layer' })] : []), el('small', { textContent: moment.made })), old, button('new', 'New'));
  })));
}

// ---- Numbers and sources ----
function table(head: string[], rows: (string | Node)[][]): HTMLTableElement {
  return el('table', {}, el('thead', {}, el('tr', {}, ...head.map(h => el('th', { textContent: h, scope: 'col' })))), el('tbody', {}, ...rows.map(r => el('tr', {}, ...r.map(c => el('td', {}, c))))));
}
interface Values { loudness: number; peak: number; delay: number; attack: number }
const n = (v: number | undefined): string => (v === undefined ? '–' : v.toFixed(1));
const rows = measured.moments as Record<string, { today?: Values; new?: Values }>;
const sceneRows = measured.scenes as Record<string, { loudness: number; peak: number }>;
$('measured-note').textContent = 'Loudness is in LUFS (loudest 0.4 s; whole scene for scenes). A higher number is louder. Peak is in dBFS; 0 is the limit. Ball sounds are up to 2 dB louder than today. Whistles are 3 dB quieter, because today they are much louder than the hits.';
$('measured').append(table(['Sound', 'Loudness today', 'Loudness new', 'Peak today', 'Peak new', 'Starts after (ms)'], [
  ...MOMENTS.filter(x => rows[x.id]?.new).map(x => { const r = rows[x.id]!; return [x.label, r.today ? n(r.today.loudness) : 'silent', n(r.new!.loudness), n(r.today?.peak), n(r.new!.peak), n(r.new!.delay)]; }),
  ...([['long', 'Scene: long rally', 'new-beach'], ['normal', 'Scene: normal rally', 'new-beach'], ['matchPoint', 'Scene: match point', 'new-beach'], ['menu', 'Scene: menu', 'new-fx']] as const).map(([id, label, key]) => [label, n(sceneRows[`${id}.today`]?.loudness), n(sceneRows[`${id}.${key}`]?.loudness), n(sceneRows[`${id}.today`]?.peak), n(sceneRows[`${id}.${key}`]?.peak), '–']),
  ...(Object.entries(measured.beds) as [string, { loudness: number }][]).map(([id, r]) => [`Background: ${NAMES[id as GameArena]}`, 'silent', n(r.loudness), '–', '–', '–']),
]));
const sizes = Object.values(__SOUND_SIZES__), total = sizes.reduce((a, b) => a + b, 0);
const kb = (bytes: number): number => Math.round(bytes / 1000), bedKb = ARENAS.map(id => __SOUND_SIZES__[BEDS[id].sample]!), allBeds = bedKb.reduce((a, b) => a + b, 0);
$('size').textContent = `All new sounds together: ${kb(total)} KB in ${sizes.length} MP3 files. A match loads ${kb(total - allBeds)} KB of effects and crowd, and one background of ${kb(Math.min(...bedKb))} to ${kb(Math.max(...bedKb))} KB. Every licence allows commercial use and changes, without a share-alike duty. All recordings are cut and mixed.`;
interface Pack { author: string; title: string; license: string; licenseUrl?: string; page: string; changes?: string }
const packs = credits.packs as Record<string, Pack>;
const link = (text: string, href: string): HTMLAnchorElement => el('a', { textContent: text, href, rel: 'noreferrer', target: '_blank' });
const uses = new Map<string, { files: Set<string>; sounds: Set<string> }>();
for (const [sound, parts] of Object.entries(layers as Record<string, string[]>)) for (const part of parts) {
  const [pack, file] = part.split('/') as [string, string?], entry = uses.get(pack) ?? { files: new Set(), sounds: new Set() };
  if (file) entry.files.add(file);
  entry.sounds.add(sound); uses.set(pack, entry);
}
$('credits').append(table(['Recording', 'Author', 'Licence', 'Used in'], [...uses].map(([key, use]) => {
  if (key === 'synthetic') return ['Made in code, not a recording', '–', '–', [...use.sounds].join(', ')];
  const p = packs[key]!, files = [...use.files].sort();
  return [el('span', {}, link(p.title, p.page), ...(files.length ? [el('details', {}, el('summary', { textContent: `${files.length} files` }), files.join(', '))] : [])), p.author, el('span', {}, p.licenseUrl ? link(p.license, p.licenseUrl) : p.license, p.changes ? ` ${p.changes}` : ''), [...use.sounds].join(', ')];
})));
