"""Measures the offline renders: measure.py <wav folder> <src folder> [--fit [name ...]]. Needs numpy.
--fit rewrites levels.json, for the named moments only when names follow.

Loudness is the loudest 400 ms with the K weighting of ITU-R BS.1770 (the "momentary" value of an EBU R128 meter), so a
short sound counts with all its energy. Values are the mean of four renders with different variations.
"""
import json, math, os, sys
import numpy as np

WAV, SRC, FIT, ONLY = sys.argv[1], sys.argv[2], '--fit' in sys.argv, sys.argv[4:]
SR, START = 48000, 0.1
N = 1 << 20

def response(b, a, z): return (b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z)
def weight(n):
    z = np.exp(-2j * np.pi * np.fft.rfftfreq(n))
    shelf = response([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585], z)
    return shelf * response([1, -2, 1], [1, -1.99004745483398, 0.99007225036621], z)
def load(name): return np.frombuffer(open(os.path.join(WAV, name + '.wav'), 'rb').read()[44:], np.float32).astype(np.float64)
def kpower(x):
    n = 1 << int(math.ceil(math.log2(len(x) + SR))); y = np.fft.irfft(np.fft.rfft(x, n) * weight(n), n)[:len(x)]
    return np.concatenate([[0], np.cumsum(y * y)])
def momentary(x):
    c, w = kpower(np.pad(x, SR // 2)), int(0.4 * SR); m = (c[w:] - c[:-w]).max() / w
    return -0.691 + 10 * math.log10(m) if m > 1e-12 else None
def quick(x):
    """The loudest 100 ms: how a hit compares with a steady sound under it."""
    c, w = kpower(np.pad(x, SR // 2)), SR // 10; return -0.691 + 10 * math.log10((c[w:] - c[:-w]).max() / w + 1e-15)
def integrated(x):
    c, w = kpower(x), int(0.4 * SR); p = (c[w::4800] - c[:-w:4800][:len(c[w::4800])]) / w; l = -0.691 + 10 * np.log10(p + 1e-15)
    p = p[l > -70]; l = l[l > -70]
    if not len(p): return None
    return -0.691 + 10 * math.log10(p[l > -0.691 + 10 * math.log10(p.mean()) - 10].mean())
def shape(x):
    """Peak, delay after the event, attack (start to peak of a 2 ms envelope), length to -30 dB, share of three bands."""
    pk = np.abs(x).max()
    if pk < 1e-5: return None
    s = x[int(START * SR):]; a = np.abs(s); on = int(np.argmax(a > pk * 0.05)); w = int(.002 * SR)
    env = np.sqrt(np.convolve(s * s, np.ones(w) / w, 'same')); top = int(env[:on + int(.4 * SR)].argmax()); alive = np.nonzero(env > env.max() * 10 ** -1.5)[0][-1]
    f = np.fft.rfftfreq(1 << 16, 1 / SR); p = np.abs(np.fft.rfft(s[on:on + int(.4 * SR)], 1 << 16)) ** 2; t = p.sum()
    return dict(peak=20 * math.log10(pk), delay=on / SR * 1000, attack=max(0, top - on) / SR * 1000, length=(alive - on) / SR * 1000, low=p[f < 250].sum() / t * 100, mid=p[(f >= 250) & (f < 2000)].sum() / t * 100, high=p[f >= 2000].sum() / t * 100, edge=20 * math.log10(max(abs(x[-1]), 1e-6)))
mean = lambda v: round(float(np.mean(v)), 1)

names = sorted({f.split('.')[1] for f in os.listdir(WAV) if f.startswith('m.')})
out = {'moments': {}, 'crowd': {}, 'beds': {}, 'scenes': {}}
for n in names:
    row = {}
    for style in ('today', 'new'):
        xs = [load(f'm.{n}.{style}.{k}') for k in (1, 2, 3, 4)]; sh = [s for s in map(shape, xs) if s]
        if sh: row[style] = {'loudness': mean([momentary(x) for x in xs]), 'quick': mean([quick(x) for x in xs]), **{k: mean([s[k] for s in sh]) for k in sh[0]}}
    out['moments'][n] = row
for f in sorted(os.listdir(WAV)):
    kind, rest = f[0], f[2:-4]
    if kind == 'c': out['crowd'][rest] = {'loudness': round(momentary(load(f[:-4])), 1), 'quick': round(quick(load(f[:-4])), 1), 'peak': mean([shape(load(f[:-4]))['peak']])}
    if kind == 'b': out['beds'][rest] = {'loudness': round(integrated(load(f[:-4])), 1)}
    if kind == 's':
        x = load(f[:-4]); out['scenes'][rest] = {'loudness': round(integrated(x), 1), 'loudest': round(momentary(x), 1), 'peak': mean([20 * math.log10(np.abs(x).max())])}
json.dump(out, open(os.path.join(SRC, 'measured.json'), 'w'), indent=1); open(os.path.join(SRC, 'measured.json'), 'a').write('\n')

hit = out['moments']['hitNormal']['today']['loudness']
# Moments without a sound today, and the crowd, sit below today's normal hit by this much.
BELOW = dict(jump=9, land=7, sand=1)
# Wanted steps away from today: the whistle is 18 dB above a normal hit, so it goes down and the ball comes up.
STEP = dict(hit=2, smash=2, net=1, wall=1, point=-3, setEnd=-3, matchWon=-3, matchLost=-3)
CROWD = dict(cheer=('point.small', 2), cheerBig=('point.big', 0), aah=('matchLost.small', 3), ooh=('crowdRise.small', 4), clap=('crowdRise.small', 4))
BED = dict(bedBeach=('beach', 9), bedCity=('city', 9), bedStadium=('stadium', 7), **{'bed' + a.title(): (a, 9) for a in ('jungle', 'snow', 'canyon', 'lake', 'moon', 'cove')})
gap = {}
for n, r in out['moments'].items():
    if 'new' not in r or n in ('hitSoft', 'hitHard', 'crowdRise'): continue
    k = {'hitNormal': 'hit'}.get(n, n)
    gap[k] = (hit - BELOW[n] if n in BELOW else r['today']['loudness'] + STEP.get(k, 0)) - r['new']['loudness']
for k, (c, d) in CROWD.items(): gap[k] = hit - d - out['crowd'][c]['loudness']
for k, (b, d) in BED.items(): gap[k] = hit - d - out['beds'][b]['loudness']
if FIT:
    path = os.path.join(SRC, 'levels.json'); levels = json.load(open(path))
    for k, g in gap.items():
        if not ONLY or k in ONLY: levels[k] = round(levels.get(k, -20 if k.startswith('bed') else 0) + g, 1)
    json.dump(dict(sorted(levels.items())), open(path, 'w'), indent=1); open(path, 'a').write('\n')
print('largest gap to the target: %.1f dB (%s)' % max((abs(g), k) for k, g in gap.items()))
fmt = lambda r: 'silent' if not r else '%6.1f LUFS pk%6.1f d%4.1f a%5.1f len%5.0f  %3.0f/%3.0f/%3.0f e%4.0f' % tuple(r[k] for k in ('loudness', 'peak', 'delay', 'attack', 'length', 'low', 'mid', 'high', 'edge'))
for n, r in out['moments'].items(): print('%-11s %-62s | %s' % (n, fmt(r.get('today')), fmt(r.get('new'))))
for part in ('crowd', 'beds', 'scenes'): print(part, out[part])
