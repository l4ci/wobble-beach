"""Bakes src/audio/sounds/*.mp3 and layers.json from the source recordings (#2877).

Usage: python3 -I scripts/build-sounds.py <source folder> src/audio/sounds
The source folder holds one folder per pack (vcsl, kimpact, krpg); src/audio/sounds/credits.json lists every pack with its
page, commit and licence. The source recordings are not in the repo. Needs numpy and ffmpeg. Each layer is cut at its real start, so a hit has no silence in
front; layers are mixed, faded at both ends and brought to one peak. Loudness per moment is set in src/audio/ball-sounds.ts.
"""
import json, math, os, subprocess, sys, tempfile
import numpy as np

SR = 44100
SRC, OUT = sys.argv[1], sys.argv[2]
INDEX = {}
for root, _, files in os.walk(SRC):
    for f in files:
        INDEX.setdefault(os.path.relpath(os.path.join(root, f), SRC).split(os.sep)[0] + '/' + f, os.path.join(root, f))
used = {}

def load(name):
    path = INDEX[name]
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

def layer(name, gain=0.0, rate=1.0, dur=0.3, hp=None, lp=None, decay=None, at=0.0, skip=None, onset=0.08):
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
    x = fade(x, 0.0003, min(0.06, dur * 0.4))
    return name, int(at * SR), x / (np.abs(x).max() + 1e-9) * 10 ** (gain / 20)

def write(out, x):
    x = x / np.abs(x).max() * 10 ** (-2 / 20)
    with tempfile.NamedTemporaryFile(suffix='.f32') as t:
        t.write(x.astype(np.float32).tobytes()); t.flush()
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', t.name, '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '112k', os.path.join(OUT, out + '.mp3')], check=True)

def bake(out, *layers):
    end = max(at + len(x) for _, at, x in layers); mix = np.zeros(end)
    for _, at, x in layers: mix[at:at + len(x)] += x
    used[out] = sorted({n for n, _, _ in layers}); write(out, mix)

V, K, R = 'vcsl/', 'kimpact/', 'krpg/'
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
with open(os.path.join(OUT, 'layers.json'), 'w') as f: json.dump(used, f, indent=1); f.write('\n')
total = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT) if f.endswith('.mp3'))
print(len(used), 'files', total, 'bytes')
