"""Bakes src/audio/sounds/*.mp3 and layers.json from the source recordings (#2877).

Usage: python3 -I scripts/build-sounds.py <source folder> src/audio/sounds
The source folder holds one folder per pack (vcsl, kimpact, krpg, kcasino, kiface) and commons/<name>/orig.<ending> or nps/<name>/orig.mp3 for each single recording; src/audio/sounds/credits.json lists every pack with its
page, commit and licence. The source recordings are not in the repo. Needs numpy and ffmpeg. Each layer is cut at its real start, so a hit has no silence in
front; layers are mixed, faded at both ends and brought to one peak. Loudness per moment is set in src/audio/ball-sounds.ts, match-sounds.ts, menu-sounds.ts, crowd.ts and ambience.ts.
"""
import json, math, os, subprocess, sys, tempfile
import numpy as np

SR = 44100
SRC, OUT = sys.argv[1], sys.argv[2]
INDEX = {}
for root, _, files in os.walk(SRC):
    for f in files:
        INDEX.setdefault(os.path.relpath(os.path.join(root, f), SRC).split(os.sep)[0] + '/' + f, os.path.join(root, f))
COMMONS = {k: os.path.join(SRC, 'commons', k, 'orig.' + e) for k, e in dict(waves='ogg', street='mp3', football='ogg', hurray='ogg', ooh='ogg', applause2='wav', howling='ogg', rainwalk='ogg', windchime='ogg').items()}
COMMONS.update({k: os.path.join(SRC, 'nps', k, 'orig.mp3') for k in ('npsrush', 'npswindtrees', 'npscabinwind', 'npscricket', 'npsraven', 'npsgull', 'ychorusfrogs1', 'ysinginglake0')})
used = {}

def load(name):
    path = COMMONS.get(name) or INDEX[name]
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)

def biquad(x, kind, f, q=0.707):
    """Causal filter: no ringing in front of an attack."""
    w = 2 * math.pi * f / SR; a = math.sin(w) / (2 * q); c = math.cos(w)
    b = [(1 - c) / 2, 1 - c, (1 - c) / 2] if kind == 'lp' else [(1 + c) / 2, -(1 + c), (1 + c) / 2]
    a0, a1, a2 = 1 + a, -2 * c, 1 - a
    b0, b1, b2, a1, a2 = b[0] / a0, b[1] / a0, b[2] / a0, a1 / a0, a2 / a0
    y = np.empty_like(x); x1 = x2 = y1 = y2 = 0.0
    for i, v in enumerate(x.tolist()):
        o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        x2, x1, y2, y1 = x1, v, y1, o
        y[i] = o
    return y

def fade(x, fin, fout):
    x = x.copy(); n, m = int(fin * SR), min(int(fout * SR), len(x))
    if n: x[:n] *= np.linspace(0, 1, n)
    if m: x[-m:] *= np.cos(np.linspace(0, math.pi / 2, m)) ** 2
    return x

def layer(name, gain=0.0, rate=1.0, dur=0.3, hp=None, lp=None, decay=None, at=0.0, skip=None, onset=0.08, fout=0.06):
    """One source: cut at its start, repitched, filtered, faded. gain in dB against the layer's own peak."""
    x = load(name)
    if skip is None:
        a = np.abs(x); first = int(np.argmax(a > onset * a.max())); x = x[max(0, first - int(0.0004 * SR)):]
    else: x = x[int(skip * SR):]
    x = x[:int(dur * rate * SR) + 2]
    if rate != 1: x = np.interp(np.arange(0, len(x) - 1, rate), np.arange(len(x)), x)
    if hp: x = biquad(x, 'hp', hp)
    if lp: x = biquad(x, 'lp', lp)
    if decay: x = x * np.exp(-np.arange(len(x)) / SR / decay)
    x = fade(x, 0.0003, min(fout, dur * 0.4))
    return name, int(at * SR), x / (np.abs(x).max() + 1e-9) * 10 ** (gain / 20)

def write(out, x, bitrate, rate=SR):
    x = x / np.abs(x).max() * 10 ** (-2 / 20)
    with tempfile.NamedTemporaryFile(suffix='.f32') as t:
        t.write(x.astype(np.float32).tobytes()); t.flush()
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', t.name, '-map_metadata', '-1', '-ar', str(rate), '-c:a', 'libmp3lame', '-b:a', bitrate, os.path.join(OUT, out + '.mp3')], check=True)

def bake(out, *layers, bitrate='112k'):
    end = max(at + len(x) for _, at, x in layers); mix = np.zeros(end)
    for _, at, x in layers: mix[at:at + len(x)] += x
    used[out] = sorted({n for n, _, _ in layers}); write(out, mix, bitrate)

def bed(out, name, start, dur, hp, lp, bitrate='48k'):
    """A stretch of ambience. Slow level changes are evened out by half, so nothing in the loop jumps out."""
    x = load(name)[int(start * SR):int((start + dur) * SR)]
    x = biquad(biquad(x, 'hp', hp), 'lp', lp)
    w = int(1.5 * SR); env = np.sqrt(np.convolve(np.pad(x * x, w, mode='reflect'), np.ones(w) / w, 'same')[w:-w]) + 1e-6
    x = x * (env / env.mean()) ** -0.5
    used[out] = [name]; write(out, x, bitrate)

LONG = 15   # seconds of a mixed background
def part(name, start, level, hp=None, lp=None, dur=LONG, at=0.0, rate=1.0, even=0.5):
    """A stretch of one recording for a mixed background. level is its RMS in dB; `even` flattens slow level changes."""
    x = load(name)[int(start * SR):int((start + dur * rate) * SR) + 2]
    if rate != 1: x = np.interp(np.arange(0, len(x) - 1, rate), np.arange(len(x)), x)
    if hp: x = biquad(x, 'hp', hp)
    if lp: x = biquad(x, 'lp', lp)
    if dur < LONG: x = fade(x, 0.15, 0.4)
    else:
        w = int(1.5 * SR); env = np.sqrt(np.convolve(np.pad(x * x, w, mode='reflect'), np.ones(w) / w, 'same')[w:-w]) + 1e-6; x = x * (env / env.mean()) ** -even
    return name, int(at * SR), x / (np.sqrt(np.mean(x * x)) + 1e-9) * 10 ** (level / 20)

def station():
    """Synthetic: the hum of a base on the moon. Two slow beating chords, air from a vent, and three far radio blips."""
    t = np.arange(int(LONG * SR)) / SR; rng = np.random.default_rng(2875)
    hum = sum(g * np.sin(2 * math.pi * f * t + p) for f, g, p in [(110, 1, 0), (110.4, .3, 1), (165, .5, 2), (220.3, .4, 0), (220.9, .12, 3), (330.2, .18, 1), (440.6, .1, 2)])
    hum *= 1 + 0.18 * np.sin(2 * math.pi * t / LONG * 2)
    air = biquad(biquad(rng.standard_normal(len(t)), 'hp', 350), 'lp', 1100); air *= (1 + 0.3 * np.sin(2 * math.pi * t / LONG * 3)) / air.std()
    blips = np.zeros(len(t))
    for when, f in ((3.2, 1320), (3.42, 1760), (9.6, 1175)):
        n = int(.16 * SR); k = int(when * SR); u = np.arange(n) / SR
        for echo in range(4): blips[k + int(echo * .27 * SR):][:n] += 10 ** (-echo * 7 / 20) * np.sin(2 * math.pi * f * u) * np.sin(math.pi * np.arange(n) / n) ** 2
    return 'synthetic', 0, 0.1 * hum / hum.std() + 0.05 * air + 0.05 * blips

def bedmix(out, *parts, bitrate='32k'):
    """Several recordings in one loop. 24 kHz is enough for a quiet background and halves the file."""
    mix = np.zeros(int(LONG * SR))
    for _, at, x in parts: x = x[:len(mix) - at]; mix[at:at + len(x)] += x
    used[out] = sorted({n for n, _, _ in parts}); write(out, mix, bitrate, 24000)

V, K, R, C, I = 'vcsl/', 'kimpact/', 'krpg/', 'kcasino/', 'kiface/'
# Ball hit: a short slap (attack 1 ms), a muted drum skin for the body of the ball, a dull thud under it.
HIT = [('footstep_concrete_001.ogg', 'BongoL_HitMuted2_v3_rr1_Mid.wav', 'impact_soft_medium_000.ogg', 'SoloClap_vl2.wav', 0.86),
       ('impact_generic_light_002.ogg', 'BongoL_HitMuted2_v2_rr2_Mid.wav', 'impact_soft_medium_002.ogg', 'SoloClap_vl4.wav', 0.80),
       ('footstep_concrete_002.ogg', 'BongoL_HitMuted2_v3_rr2_Mid.wav', 'impact_soft_medium_003.ogg', 'SoloClap_vl1.wav', 0.92),
       ('impact_generic_light_004.ogg', 'BongoL_HitMuted2_v2_rr1_Mid.wav', 'impact_soft_medium_004.ogg', 'SoloClap_vl4.wav', 0.84)]
for i, (slap, skin, thud, palm, rate) in enumerate(HIT):
    bake(f'hit-{i + 1}', layer(K + slap, -1, 1.15, 0.09), layer(V + skin, -2, rate, 0.2, hp=130, decay=0.055), layer(K + thud, -8, 1.2, 0.12), layer(V + palm, -2, 0.8, 0.09, hp=600, lp=7000, decay=0.028))
# Smash: a flat hand slap on top, a deep drum and a heavy punch under it.
SMASH = [('SoloClap_vl4.wav', 'TomL_HitM_v4_rr1_Mid.wav', 'impact_punch_heavy_001.ogg', 1.2), ('SoloClap_vl3.wav', 'TomL_HitM_v4_rr2_Mid.wav', 'impact_punch_heavy_003.ogg', 1.12), ('SoloClap_vl2.wav', 'TomH_HitM_v4_rr2_Mid.wav', 'impact_punch_heavy_004.ogg', 0.95)]
for i, (palm, tom, punch, rate) in enumerate(SMASH):
    bake(f'smash-{i + 1}', layer(V + palm, 2, 0.8, 0.18, hp=400, decay=0.05), layer(K + 'footstep_concrete_000.ogg', -3, 1.0, 0.1), layer(V + tom, -4, rate, 0.34, hp=80, decay=0.11), layer(K + punch, -8, 1.1, 0.26, onset=0.3))
# Net: cloth that gives, a light touch and a small rattle.
for i, (cloth, rate) in enumerate([('cloth_4.ogg', 1.5), ('cloth_belt_2.ogg', 1.3), ('cloth_2.ogg', 1.7)]):
    bake(f'net-{i + 1}', layer(R + cloth, 0, rate, 0.26, hp=350, decay=0.12, onset=0.25), layer(K + f'impact_soft_medium_00{i}.ogg', -5, 1.5, 0.1), layer(V + 'LShaker_Hit_rr1_Mid.wav', -15, 0.8, 0.16, decay=0.05))
for i in range(3):
    bake(f'wall-{i + 1}', layer(K + f'impact_plank_medium_00{[4, 0, 3][i]}.ogg', 0, 1.25, 0.18, decay=0.05), layer(K + f'impact_generic_light_00{i}.ogg', -4, 0.9, 0.1), layer(V + f'Quinto_HitN_v3_rr{[1, 2, 1][i]}_Sum.wav', -5, [1.0, 1.05, 0.94][i], 0.2, decay=0.07))
# Sand: grains (steps in snow and grass, a shaker) over a dull thud.
for i in range(3):
    bake(f'sand-{i + 1}', layer(K + f'impact_soft_heavy_00{i}.ogg', 0, 1.05, 0.3, decay=0.12), layer(K + f'footstep_snow_00{[0, 1, 3][i]}.ogg', -1, 0.85, 0.36, hp=250), layer(V + f'LShaker_Shake1D_rr{[2, 3, 2][i]}_Mid.wav', -13, [0.7, 0.66, 0.8][i], 0.32, lp=5200, decay=0.1, onset=0.3))
for i in range(4):
    bake(f'land-{i + 1}', layer(K + f'impact_soft_medium_00{i}.ogg', -2, 0.95, 0.16), layer(K + f'footstep_snow_00{[2, 4, 0, 3][i]}.ogg', 0, 1.15, 0.24, hp=180, decay=0.09))
for i in range(4):
    bake(f'jump-{i + 1}', layer(K + f'footstep_grass_00{[0, 1, 2, 4][i]}.ogg', 0, 1.2, 0.12, hp=160, decay=0.05), layer(R + f'cloth_{[4, 2, 4, 2][i]}.ogg', -6, [1.9, 2.1, 2.2, 1.8][i], 0.14, hp=400, decay=0.05, onset=0.3))
# Countdown, serve, whistles and the tunes of a set or match end (#2878).
bake('tick-1', layer(V + 'wood_click_f_rr2.wav', 0, 0.8, 0.22, onset=0.15), layer(V + 'Marimba_hit_Outrigger_C6_med_01.wav', -8, 1.0, 0.25))
bake('whistle-short-1', layer(V + 'Main_BallWhistle_Short-001.wav', 0, 1.0, 0.42, hp=900, onset=0.3), bitrate='96k')
bake('whistle-long-1', layer(V + 'Main_BallWhistle_Long-001.wav', 0, 1.0, 1.05, hp=900, onset=0.3), bitrate='96k')
bake('marimba-c5-1', layer(V + 'Marimba_hit_Outrigger_B4_med_01.wav', 0, 2 ** (1 / 12), 0.9, hp=250), bitrate='80k')
bake('marimba-c4-1', layer(V + 'Marimba_hit_Outrigger_C4_loud_01.wav', 0, 1.0, 1.0, hp=150), bitrate='80k')
bake('xylo-c6-1', layer(V + 'Xylo_Medium_C6_ff_01_far.wav', 0, 1.0, 0.45), bitrate='80k')
bake('glock-c6-1', layer(V + 'glock_medium_C6_01.wav', 0, 1.0, 1.0), bitrate='96k')
bake('belltree-1', layer(V + 'BellTree_Stroke_6_Mid.wav', 0, 1.0, 1.3), bitrate='96k')
bake('clap-1', *[layer(V + f'Clap_rr{n}.wav', -2, r, 0.3, hp=300, at=t, decay=0.06, onset=0.2) for n, r, t in [(1, 1.0, 0), (3, 0.9, 0.012), (5, 1.1, 0.02), (6, 0.95, 0.007)]], bitrate='96k')
# Menus, gold and level-up (#2879).
bake('tap-1', layer(I + 'click_005.wav', 0, 1.0, 0.05), layer(V + 'wood_click_mp.wav', -7, 0.7, 0.07))
bake('tab-1', layer(I + 'drop_003.wav', 0, 1.5, 0.08), layer(V + 'wood_click_pp_rr2.wav', -6, 1.0, 0.07))
bake('cloth-1', layer(R + 'cloth_1.ogg', 0, 1.3, 0.24, hp=200, onset=0.2))
bake('cloth-2', layer(R + 'cloth_3.ogg', 0, 1.6, 0.2, hp=250, onset=0.2))
bake('coins-1', layer(R + 'handle_coins_2.ogg', 0, 1.0, 0.3, onset=0.3), layer(C + 'chips-collide-2.ogg', -5, 1.0, 0.2, onset=0.3))
bake('coins-2', layer(R + 'handle_coins.ogg', 0, 1.0, 0.5, onset=0.3), layer(C + 'chips-handle-5.ogg', -8, 1.1, 0.4))
# Crowd: a small beach crowd, a stadium roar, the breath before a match point, the sigh after a loss.
# The cheers are longer than any use of them in crowd.ts, which fades them out before they end (#2916).
bake('cheer-small-1', layer('hurray', 0, 1.0, 2.9, hp=200, skip=5.85, fout=1.1), layer('applause2', -3, 1.0, 5.5, hp=200, skip=0.75), bitrate='56k')
bake('cheer-big-1', layer('football', 0, 1.0, 5.5, hp=140, skip=58.6), bitrate='56k')
bake('ooh-1', layer('ooh', 0, 1.0, 1.7, hp=180, skip=0.22), bitrate='56k')
bake('aah-1', layer('ooh', 0, 0.92, 1.7, hp=160, skip=2.72), bitrate='56k')
# The background of each arena (#2880).
os.makedirs(os.path.join(OUT, 'beds'), exist_ok=True)
bed('beds/bed-beach', 'waves', 170, 14, 90, 9000)
bed('beds/bed-city', 'street', 141, 14, 90, 9000)
bed('beds/bed-stadium', 'football', 101, 14, 120, 8000)
# The other six arenas. Each one follows the picture: what stands in the scene is what sounds.
bedmix('beds/bed-jungle', part('rainwalk', 5, -23, 700, 9000), part('npsrush', 40, -20, 150, 1800))                       # birds and insects, the waterfall
bedmix('beds/bed-snow', part('npswindtrees', 90, -20, 130, 5000, even=.3), part('howling', 64, -32, 500, 4000, even=0))     # wind in the firs, a thin cold whistle
bedmix('beds/bed-canyon', part('npscabinwind', 7, -20, 110, 3000, even=.3), part('npscricket', 7, -33, 2500, 10000), part('npsraven', 2.6, -32, 500, 2600, dur=2.6, at=8.2, rate=.92))   # dry wind, desert crickets, a far raven
bedmix('beds/bed-lake', part('waves', 217.9, -20, 180, 3500), part('ychorusfrogs1', 9, -32, 1500, 9000), part('windchime', 34, -31, 500, 7000, even=0))   # small water, the evening chorus, a wind chime under the lanterns
bedmix('beds/bed-moon', station(), part('ysinginglake0', 82, -34, 180, 2500, rate=.8, even=.3))                               # the base hums; far away the ice of a lake sings
bedmix('beds/bed-cove', part('waves', 90, -20, 110, 5000, even=.8), part('npsgull', .2, -33, 900, 4000, dur=1.7, at=3.0, rate=.95), part('npsgull', 2.2, -37, 900, 3000, dur=1.5, at=10.4))   # a calm bay, two far gulls
with open(os.path.join(OUT, 'layers.json'), 'w') as f: json.dump(used, f, indent=1); f.write('\n')
total = sum(os.path.getsize(os.path.join(OUT, f + '.mp3')) for f in used)
print(len(used), 'files', total, 'bytes')
