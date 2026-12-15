"""Original background music for the MonKpa demo: calm, upbeat tutorial bed.

98 BPM, G major, I-V-vi-IV (G D Em C). Soft electric piano, plucked arpeggio, warm pad,
bass, light kick, clap and shaker; gentle reverb. Writes a 48 kHz stereo WAV.
"""
import sys, numpy as np
from scipy.signal import fftconvolve, butter, sosfilt
from scipy.io import wavfile

SR = 48000
DUR = float(sys.argv[1]) if len(sys.argv) > 1 else 170.0
OUT = sys.argv[2] if len(sys.argv) > 2 else '/home/claude/demo/music.wav'
BPM = 98; BEAT = 60 / BPM; BAR = 4 * BEAT
N = int((DUR + 4) * SR)
rng = np.random.default_rng(7)

def midi(n): return 440 * 2 ** ((n - 69) / 12)

# chords as MIDI notes (G D Em C), voiced close around middle C
CHORDS = [[55, 59, 62, 67], [50, 54, 57, 62], [52, 55, 59, 64], [48, 52, 55, 60]]
ROOTS = [43, 38, 40, 36]

L = np.zeros(N); R = np.zeros(N)

def add(sig, t, pan=0.0, gain=1.0):
    i = int(t * SR)
    if i >= N: return
    s = sig[: N - i] * gain
    L[i:i + len(s)] += s * np.sqrt(0.5 * (1 - pan)); R[i:i + len(s)] += s * np.sqrt(0.5 * (1 + pan))

def env(n, a, d):
    t = np.arange(n) / SR
    e = np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / d)
    return e

def epiano(f, length, vel=1.0):
    n = int(length * SR); t = np.arange(n) / SR
    s = (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t / 0.25) + 0.12 * np.sin(2 * np.pi * 3.01 * f * t) * np.exp(-t / 0.12))
    e = env(n, 0.004, 0.9) * np.minimum(1, (length - t) / 0.08).clip(0, 1)
    return s * e * vel

def pluck(f, length, vel=1.0):
    n = int(length * SR); t = np.arange(n) / SR
    s = np.zeros(n)
    for h in range(1, 9):
        s += np.sin(2 * np.pi * f * h * t) * np.exp(-t * (3 + 2.2 * h * h)) / h ** 1.2
    return s * env(n, 0.002, 0.6) * vel

def pad(freqs, length):
    n = int(length * SR); t = np.arange(n) / SR
    s = np.zeros(n)
    for f in freqs:
        for det in (-0.12, 0.12):
            ff = midi(f) * 2 ** (det / 12)
            s += np.sin(2 * np.pi * ff * t) + 0.3 * np.sin(2 * np.pi * 2 * ff * t) + 0.12 * np.sin(2 * np.pi * 3 * ff * t)
    a = np.minimum(1, t / 0.8) * np.minimum(1, (length - t) / 0.8).clip(0, 1)
    return s * a / (len(freqs) * 2)

def bass(f, length):
    n = int(length * SR); t = np.arange(n) / SR
    s = np.sin(2 * np.pi * f * t) + 0.25 * np.sin(2 * np.pi * 2 * f * t)
    s = np.tanh(1.5 * s)
    return s * env(n, 0.005, 0.5) * np.minimum(1, (length - t) / 0.04).clip(0, 1)

def kick():
    n = int(0.45 * SR); t = np.arange(n) / SR
    f = 45 + 75 * np.exp(-t / 0.04)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * np.exp(-t / 0.16)

HP = butter(2, 6000, 'hp', fs=SR, output='sos'); BP = butter(2, [900, 5000], 'bp', fs=SR, output='sos')
def shaker():
    n = int(0.09 * SR); t = np.arange(n) / SR
    return sosfilt(HP, rng.standard_normal(n)) * np.exp(-t / 0.025)
def clap():
    n = int(0.3 * SR); t = np.arange(n) / SR
    x = sosfilt(BP, rng.standard_normal(n))
    e = np.exp(-t / 0.09)
    for k in (0.0, 0.011, 0.022): e += 0.6 * np.exp(-np.maximum(t - k, 0) / 0.006) * (t >= k)
    return x * e * 0.5

K, SHK, CLP = kick(), shaker(), clap()
# melody (scale degrees over each chord) for the B sections, in eighth notes, None = rest
MEL = [[74, None, 71, 74, 76, None, 74, 71], [74, None, 69, 74, 73, None, 69, 66],
       [71, None, 67, 71, 74, None, 76, 74], [72, None, 67, 69, 71, None, 67, 64]]

bars = int(DUR / BAR) + 2
for b in range(bars):
    t0 = b * BAR; ci = b % 4; ch = CHORDS[ci]
    section = 'intro' if b < 4 else ('A' if (b // 8) % 2 == 1 else 'B') if b < bars - 4 else 'outro'
    # pad every bar
    add(pad(ch, BAR + 0.6), t0, 0.0, 0.08)
    # electric piano: beat 1 and the "and" of 2
    for off, v in ((0, 1.0), (1.5 * BEAT, 0.7), (3 * BEAT, 0.55)):
        for k, nte in enumerate(ch):
            add(epiano(midi(nte), 1.2 * BEAT, v), t0 + off + k * 0.006, -0.25 + 0.17 * k, 0.09)
    if section == 'intro':
        continue
    # bass: root on 1, fifth-ish pickup
    r = ROOTS[ci]
    add(bass(midi(r), 1.4 * BEAT), t0, 0, 0.12)
    add(bass(midi(r), 0.45 * BEAT), t0 + 1.5 * BEAT, 0, 0.09)
    add(bass(midi(r + 7), 0.9 * BEAT), t0 + 2 * BEAT, 0, 0.10)
    add(bass(midi(r + 12 if ci % 2 else r), 0.45 * BEAT), t0 + 3.5 * BEAT, 0, 0.08)
    if section == 'outro':
        continue
    # drums
    for bt in (0, 2): add(K, t0 + bt * BEAT, 0, 0.26)
    add(K, t0 + 2.75 * BEAT, 0, 0.11)
    for bt in (1, 3): add(CLP, t0 + bt * BEAT, 0.1, 0.18)
    for s in range(8):
        sw = 0.04 * BEAT if s % 2 else 0
        add(SHK, t0 + s * BEAT / 2 + sw, 0.45, 0.10 if s % 2 else 0.06)
    # arpeggio pluck in eighths
    arp = [ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[3] + 12, ch[2] + 12, ch[1] + 12, ch[2] + 12, ch[3] + 12]
    for s, nte in enumerate(arp):
        add(pluck(midi(nte), 0.6), t0 + s * BEAT / 2, -0.4 + 0.1 * (s % 4), 0.08)
    if section == 'B':
        for s, nte in enumerate(MEL[ci]):
            if nte: add(pluck(midi(nte + 12), 0.9, 1.0), t0 + s * BEAT / 2 + 0.01, 0.3, 0.10)

# reverb: decaying noise impulse, different per side
n_ir = int(2.2 * SR); tt = np.arange(n_ir) / SR
irL = rng.standard_normal(n_ir) * np.exp(-tt / 0.55); irR = rng.standard_normal(n_ir) * np.exp(-tt / 0.55)
lp = butter(1, 5000, 'lp', fs=SR, output='sos'); irL, irR = sosfilt(lp, irL), sosfilt(lp, irR)
irL /= np.sqrt((irL ** 2).sum()); irR /= np.sqrt((irR ** 2).sum())
wetL = fftconvolve(L, irL)[:N]; wetR = fftconvolve(R, irR)[:N]
L, R = L + 0.28 * wetL, R + 0.28 * wetR
# gentle low cut and soft limit
hp = butter(2, 30, 'hp', fs=SR, output='sos'); L, R = sosfilt(hp, L), sosfilt(hp, R)
mix = np.stack([L, R], 1)[: int(DUR * SR)]
# fades
n = len(mix); fi, fo = int(1.5 * SR), int(4.0 * SR)
mix[:fi] *= np.linspace(0, 1, fi)[:, None]; mix[-fo:] *= np.linspace(1, 0, fo)[:, None] ** 1.5
rms = np.sqrt((mix ** 2).mean()); mix *= 10 ** (-19 / 20) / rms  # about -19 dBFS RMS: background level
mix = np.tanh(mix * 1.2) / 1.2
print('peak dBFS', round(20 * np.log10(np.abs(mix).max()), 1), 'secs', round(n / SR, 1))
wavfile.write(OUT, SR, (mix * 32767).astype(np.int16))
