"""Own soundtrack of the Reels: "Dead Signal". Everything is synthesised here, no samples.

Industrial / sci-fi, 120 BPM, 4/4, F# phrygian colour, 60 s. No lead melody on purpose.
Every scene cut in scripts/reels.mjs falls on a half second, so cuts always land on a beat.
Usage: python3 scripts/reels-track.py out.wav   (needs numpy; same numpy, same file)
"""
import sys
import wave
import numpy as np

SR = 44100
BPM = 120
STEP = 60 / BPM / 4                  # one 16th note = 0.125 s
BAR = 16 * STEP                      # 2 s
BARS = 30
DUR = BARS * BAR                     # 60 s
N = int(SR * DUR)
rng = np.random.default_rng(20261228)

# Two-bar patterns, 32 steps of a 16th note: {step: strength}
KICK = {0: 1, 10: .7, 16: 1, 23: .55, 26: .75}
ANVIL = {8: 1, 30: .6}               # wide, lonely hits on beat 3 and on a late pickup
SHEET = {24: 1}
PIPE = {3: .5, 13: .7, 19: .45, 22: .6}
ACCENT = [1, .35, .5, .35, .8, .35, .5, .7, .45, .35, .9, .35, .5, .35, .7, .4]
# Bass root per bar (Hz). One pulse note, it only leans on the neighbour note at phrase ends.
FS, G, E_, A = 46.25, 49.0, 41.2, 55.0
ROOTS = [FS, FS, FS, G, FS, FS, E_, G]


def bus():
    return np.zeros((N, 2))


def put(dst, t, sig, gain=1.0, pan=0.0):
    i = int(round(t * SR))
    if i >= N or i < 0:
        return
    sig = sig[:N - i]
    a = (pan + 1) * np.pi / 4
    dst[i:i + len(sig), 0] += sig * gain * np.cos(a) * 1.414
    dst[i:i + len(sig), 1] += sig * gain * np.sin(a) * 1.414


def band(x, lo, hi):
    """Zero-phase band filter with soft edges."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    g = 1 / (1 + (f / hi) ** 6)
    if lo:
        g *= 1 - 1 / (1 + (f / lo) ** 6)
    return np.fft.irfft(np.fft.rfft(x, axis=0) * (g if x.ndim == 1 else g[:, None]), len(x), axis=0)


def metal(f0, ratios, decay, bright, dur=1.8):
    """Struck metal: inharmonic modes plus a short noise strike."""
    t = np.arange(int(dur * SR)) / SR
    out = np.zeros_like(t)
    for k, r in enumerate(ratios):
        f = f0 * r
        if f > 15000:
            continue
        amp = bright ** k * rng.uniform(.7, 1.1)
        out += amp * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t / (decay / (1 + .35 * k)))
        out += .5 * amp * np.sin(2 * np.pi * f * 1.0037 * t) * np.exp(-t / (decay * .8 / (1 + .35 * k)))
    strike = band(rng.standard_normal(len(t)), 900, 9000) * np.exp(-t / .012)
    out = np.tanh(out * .9) + strike * 1.1
    return out * np.minimum(1, t / .0008) * np.minimum(1, (dur - t) / .05)


def kick():
    t = np.arange(int(.5 * SR)) / SR
    ph = 2 * np.pi * (46 * t + 5.2 * (1 - np.exp(-t / .028)))
    x = np.sin(ph) * np.exp(-t / .16)
    x += band(rng.standard_normal(len(t)), 1200, 6000) * np.exp(-t / .004) * .35
    return np.tanh(x * 2.2) * .8 * np.minimum(1, (.5 - t) / .05)


def bass_note(f, cut, accent):
    """Detuned saw pair, additive, so the filter is just the harmonic weights."""
    L = int(STEP * .92 * SR)
    t = np.arange(L) / SR
    env = np.exp(-t / (.045 + .05 * accent)) * np.minimum(1, t / .002) * np.minimum(1, (t[-1] - t) / .006)
    out = np.zeros(L)
    for h in range(1, 40):
        w = 1 / h / (1 + (h * f / cut) ** 4) ** .5
        if w < .001:
            break
        out += w * (np.sin(2 * np.pi * f * h * t) + .8 * np.sin(2 * np.pi * f * 1.006 * h * t + h))
    return np.tanh(out * 1.6) * env


def data_burst(dur):
    """Modem-like chatter: the dead internet talking to itself."""
    out = np.zeros(int(dur * SR))
    cell = int(.0156 * SR)
    ph = 0.0
    for i in range(0, len(out) - cell, cell):
        f = rng.choice([1070, 1270, 2025, 2225, 3180])
        on = rng.random() < .72
        seg = ph + 2 * np.pi * f * np.arange(cell) / SR
        out[i:i + cell] = np.sign(np.sin(seg)) * .4 * on * np.hanning(cell) ** .3
        ph = seg[-1]
    return band(out, 700, 5200)


def riser(dur):
    n = int(dur * SR)
    t = np.linspace(0, 1, n)
    x = rng.standard_normal(n)
    return (band(x, 300, 1500) * (1 - t) + band(x, 2500, 9000) * t) * t ** 2.6


def reverb(x, secs, lo, hi):
    n = int(secs * SR)
    t = np.arange(n) / SR
    m = 1 << int(np.ceil(np.log2(len(x) + n)))
    out = np.zeros_like(x)
    for c in (0, 1):
        ir = band(rng.standard_normal(n), lo, hi) * np.exp(-t * 6.9 / secs) * np.minimum(1, t / .012)
        ir /= np.sqrt((ir ** 2).sum())
        out[:, c] = np.fft.irfft(np.fft.rfft(x[:, c], m) * np.fft.rfft(ir, m), m)[:len(x)]
    return out


def level(bar):
    """0..1 intensity. Full energy early, a drop at bar 14, a harder second half."""
    if bar < 2: return .55
    if bar < 6: return .75
    if bar < 12: return .95
    if bar < 14: return .45
    if bar < 28: return 1
    return .5


drums, metals, bass, pad, fx = bus(), bus(), bus(), bus(), bus()
KICK_S = kick()
# every strike sits on a slightly different pitch, so the metal reads as impact and not as a tune
ANVILS = [metal(f, [1, 1.83, 2.71, 3.64, 5.15, 6.9, 8.43], .3, .66) for f in (287, 311, 338)]
SHEETS = [metal(f, [1, 1.47, 2.09, 2.56, 3.39, 4.08, 5.21, 6.63, 8.1, 11.3, 14.7], .5, .84, 2.2) for f in (163, 179)]
PIPES = [metal(f, [1, 2.76, 5.4, 8.9], .16, .5, .7) for f in (587, 743, 911)]

for b in range(BARS):
    t0, lv = b * BAR, level(b)
    half = 16 * (b % 2)
    for s in range(16):
        t, p = t0 + s * STEP, s + half
        if p in KICK and (lv > .5 or s == 0) and b < 29:
            put(drums, t, KICK_S, .62 * KICK[p] * (.55 + .45 * lv))
        if p in ANVIL and b < 29:
            put(metals, t, ANVILS[rng.integers(3)], .62 * ANVIL[p] * (.6 + .4 * lv), rng.uniform(-.25, .25))
        if p in SHEET and lv > .6:
            put(metals, t, SHEETS[rng.integers(2)], .50 * lv, .35)
        if p in PIPE and lv > .7:
            put(metals, t, PIPES[rng.integers(3)], .42 * PIPE[p] * lv, -.5 if s < 8 else .5)
        if lv > .5 and b < 29:                       # dry metallic tick, quieter off the beat
            L = int(.035 * SR); a = np.arange(L) / SR
            tick = band(rng.standard_normal(L), 6000, 13000) * np.exp(-a / .007)
            put(drums, t, tick, (.34 if s % 4 == 2 else .15) * lv * rng.uniform(.7, 1.1), .2 * (-1) ** s)
        if b < 29:                                   # the pulse
            sweep = .5 - .5 * np.cos(2 * np.pi * (t / 16))
            cut = 260 + 1900 * lv * (.25 + .75 * sweep) * (.5 + .5 * ACCENT[s])
            f = ROOTS[b % 8] * 2
            put(bass, t, bass_note(f, cut, ACCENT[s]), .30 * ACCENT[s] * (.35 + .65 * lv), .12 * (-1) ** s)

# drone: two slow-beating fifthless tones, plus filtered air
t = np.arange(N) / SR
for f, g, pan in ((FS, .16, 0), (FS * 2.004, .10, -.4), (FS * 2 * 1.0595, .035, .5), (FS * 4.01, .03, .3)):
    put(pad, 0, np.sin(2 * np.pi * f * t + 1.3 * np.sin(2 * np.pi * .11 * t)) * (.65 + .35 * np.sin(2 * np.pi * t / 11 + pan)), g, pan)
air = band(rng.standard_normal((N, 2)), 250, 1400)
pad += air * (.012 + .012 * np.sin(2 * np.pi * t / 8) ** 2)[:, None]

# phrase marks: riser into it, sub drop on it, data chatter before it
for b in (0, 6, 14, 20, 28):
    L = int(1.6 * SR); a = np.arange(L) / SR
    put(fx, b * BAR, np.sin(2 * np.pi * (34 * a + 6 * (1 - np.exp(-a / .25)))) * np.exp(-a / .5) * np.minimum(1, (1.6 - a) / .1), .42)
    put(metals, b * BAR, SHEETS[0], .6, -.2)
    if b:
        put(fx, b * BAR - 1.5, riser(1.5), .5)
for b, pan in ((1, .6), (5, -.6), (9, .5), (13, -.5), (17, .6), (19, -.3), (23, .6), (27, -.6)):
    put(fx, b * BAR + 12 * STEP, data_burst(4 * STEP), .2, pan)

# kick ducks bass and pad so the low end stays readable on a phone
duck = np.ones(N)
for b in range(29):
    for s in range(16):
        if s + 16 * (b % 2) in KICK and (level(b) > .5 or s == 0):
            i = int((b * BAR + s * STEP) * SR); a = np.arange(int(.22 * SR)) / SR
            seg = 1 - .6 * np.exp(-a / .07)
            duck[i:i + len(a)] = np.minimum(duck[i:i + len(a)], seg[:N - i])

mix = drums + metals + (bass + pad) * duck[:, None] + fx
mix += reverb(metals, 2.6, 180, 6500) * .30 + reverb(drums + fx, 1.1, 250, 5000) * .10
f = np.fft.rfftfreq(N, 1 / SR)
mix = np.fft.irfft(np.fft.rfft(mix, axis=0) * (1 - 1 / (1 + (np.maximum(f, 1e-9) / 28) ** 4))[:, None], N, axis=0)
body = band(mix, 700, 7000)          # presence: most people listen on a phone speaker
mix = np.tanh((mix * .8 + body * 1.1) * .85)
mix[:int(.003 * SR)] *= np.linspace(0, 1, int(.003 * SR))[:, None]
fo = int(1.2 * SR)
mix[-fo:] *= (np.linspace(1, 0, fo) ** 1.5)[:, None]
mix *= .74 / np.abs(mix).max()

with wave.open(sys.argv[1], 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((mix * 32767).round().astype('<i2').tobytes())
