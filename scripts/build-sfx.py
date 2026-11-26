#!/usr/bin/env python3
"""
Builds the game's recorded sound bank from CC0 recordings (Freesound previews, see
scripts/sfx-sources/CREDITS.md) into public/assets/dont-blink/audio/sfx/*.mp3.

Every clip is: mono (so the game can place it in 3D), trimmed to start on its onset, faded,
processed (pitch, filters, distortion, reverse, echo) and loudness-levelled per role with
pyloudnorm, with a true-peak ceiling. The jumpscare stingers are ORIGINAL layered mixes of
several recordings (scream + metal + bass), built so their first transient is at sample 0, which
is what lets the game sync them to the frame where the creature hits the lens.

Run:  python3 scripts/build-sfx.py      (needs ffmpeg, numpy, scipy, pyloudnorm)
"""
import json, os, subprocess, sys
import numpy as np
from scipy import signal
import pyloudnorm as pyln
from scipy.ndimage import minimum_filter1d

SR = 44100
ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'sfx-sources')
OUT = os.path.join(ROOT, '..', 'public', 'assets', 'dont-blink', 'audio', 'sfx')
meter = pyln.Meter(SR)


def load(name):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(SRC, name + '.mp3'), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)


def seg(x, a, b=None):
    return x[int(a * SR): (int(b * SR) if b is not None else None)].copy()


def onset(x, below_peak_db=24, back=0.01):
    """Trims silence before the first frame within `below_peak_db` of the loudest frame."""
    win = int(0.01 * SR)
    n = len(x) // win
    rms = np.sqrt(np.mean(x[: n * win].reshape(n, win) ** 2, axis=1) + 1e-12)
    db = 20 * np.log10(rms)
    i = int(np.argmax(db > db.max() - below_peak_db))
    return x[max(0, i * win - int(back * SR)):]


def fade(x, fin=0.005, fout=0.08):
    x = x.copy()
    a, b = int(fin * SR), int(fout * SR)
    if a: x[:a] *= np.linspace(0, 1, a)
    if b and b < len(x): x[-b:] *= np.linspace(1, 0, b) ** 2
    return x


def pitch(x, factor):
    """Varispeed: factor < 1 is lower AND slower, like slowing a tape (good for creatures)."""
    n = int(len(x) / factor)
    return signal.resample(x, n)


def lp(x, hz, order=4):
    return signal.sosfilt(signal.butter(order, hz, 'low', fs=SR, output='sos'), x)


def hp(x, hz, order=2):
    return signal.sosfilt(signal.butter(order, hz, 'high', fs=SR, output='sos'), x)


def bp(x, lo, hi, order=2):
    return signal.sosfilt(signal.butter(order, [lo, hi], 'band', fs=SR, output='sos'), x)


def drive(x, amount):
    """Soft-clip distortion (tanh), normalised back to the input peak."""
    p = np.abs(x).max() + 1e-9
    y = np.tanh(x / p * amount)
    return y / (np.abs(y).max() + 1e-9) * p


def echo(x, delays=(0.09, 0.17, 0.29, 0.43), decay=0.45, tail=1.0):
    y = np.concatenate([x, np.zeros(int(tail * SR))])
    for k, d in enumerate(delays):
        i = int(d * SR)
        y[i:i + len(x)] += x * (decay ** (k + 1))
    return y


def room(x, seconds=1.6, wet=0.35, seed=1):
    """A cheap concrete-room reverb: convolution with decaying noise."""
    rng = np.random.default_rng(seed)
    n = int(seconds * SR)
    ir = rng.standard_normal(n) * np.exp(-np.linspace(0, 7, n))
    ir = lp(ir, 3500)
    ir /= np.sqrt(np.sum(ir ** 2))
    wetsig = signal.fftconvolve(x, ir)
    dry = np.concatenate([x, np.zeros(len(wetsig) - len(x))])
    y = dry * (1 - wet) + wetsig * wet
    return y


def mix(*layers):
    """layers: (signal, offset_seconds, gain)."""
    n = max(int(o * SR) + len(s) for s, o, g in layers)
    y = np.zeros(n)
    for s, o, g in layers:
        i = int(o * SR)
        y[i:i + len(s)] += s * g
    return y


def rough(x, depth=0.45, lo=45, hi=95, seed=11):
    """Roughness: fast loudness flutter at 30-150 Hz, the acoustic signature that makes screams (and
    alarms) activate the amygdala (Arnal et al., Current Biology 2015). The rate wanders so it stays
    organic rather than a buzz."""
    rng = np.random.default_rng(seed)
    n = len(x)
    knots = rng.uniform(lo, hi, size=max(2, n // (SR // 8)))
    rate = np.interp(np.arange(n), np.linspace(0, n - 1, len(knots)), knots)
    phase = 2 * np.pi * np.cumsum(rate) / SR
    return x * (1 - depth * (0.5 + 0.5 * np.sin(phase)))


def squash(x, amount=1.5, length=3.6):
    """Stinger mastering: cut to `length`, saturate gently, then let it decay after the first second
    (a hit and a tail, not a wall of sound)."""
    y = drive(x[: int(length * SR)], amount)
    t = np.arange(len(y)) / SR
    y *= np.where(t < 0.9, 1.0, 10 ** (-(t - 0.9) * 6 / 20))     # -6 dB per second after 0.9 s
    return fade(y, 0.001, 0.6)


def level(x, lufs, peak_db=-1.5):
    """Loudness-normalise to `lufs` (integrated), then cap the sample peak."""
    pad = x if len(x) > SR * 0.5 else np.concatenate([x, np.zeros(int(SR * 0.5) - len(x))])
    cur = meter.integrated_loudness(pad)
    y = x * (10 ** ((lufs - cur) / 20)) if np.isfinite(cur) else x
    pk = np.abs(y).max()
    cap = 10 ** (peak_db / 20)
    if pk > cap: y *= cap / pk
    return y


report = {}


def write(name, x, lufs, role):
    x = level(fade(x), lufs)
    os.makedirs(OUT, exist_ok=True)
    pcm = (np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-',
                    '-codec:a', 'libmp3lame', '-b:a', '112k', os.path.join(OUT, name + '.mp3')], input=pcm, check=True)
    pad = x if len(x) > SR * 0.5 else np.concatenate([x, np.zeros(int(SR * 0.5) - len(x))])
    report[name] = {'role': role, 'seconds': round(len(x) / SR, 2), 'lufs': round(meter.integrated_loudness(pad), 1),
                    'peak_db': round(20 * np.log10(np.abs(x).max() + 1e-9), 1)}


S = {n[:-4]: load(n[:-4]) for n in os.listdir(SRC) if n.endswith('.mp3')}

# ---------------- environment (placed far away and around the player by the game) -------------
write('thunder', fade(seg(S['thunder_b'], 0.0, 13.0), 0.002, 3.5), -18, 'env')
write('thunder_far', fade(lp(seg(S['thunder_a'], 0.2, 15.9), 700), 0.6, 4.0), -22, 'env')
write('door_slam', onset(seg(S['door_metal_slam'], 0.0, 2.2)), -18, 'env')
write('door_far', room(lp(seg(S['door_distant'], 0.8, 3.6), 2200), 2.0, 0.5), -21, 'env')
write('door_smash', onset(seg(S['door_smash'], 1.0, 4.6)), -18, 'env')
write('metal_far', room(lp(onset(seg(S['boom_metal'], 0.0, 2.0)), 1600), 2.2, 0.55, 3), -21, 'env')
write('metal_bang', onset(seg(S['bang_metallic'], 0.0, 2.4)), -18, 'env')
write('pipe_groan', room(lp(pitch(seg(S['creak_long'], 0.0, 10.0), 0.55), 2500), 1.8, 0.4, 5), -24, 'env')
write('door_creak', pitch(S['creak_door'], 0.8), -22, 'env')

# ---------------- creature (the game places these where the creature is) -----------------------
write('breath_wet', lp(pitch(S['breath_heavy'], 0.84), 3200), -22, 'creature')
write('breath_close', hp(S['breath_heavy2'], 120), -24, 'creature')
write('inhale', onset(seg(S['inhale'], 0.2, 1.4)), -20, 'creature')
write('growl_deep', rough(drive(lp(pitch(seg(S['roar_monster'], 1.3, 4.7), 0.72), 2400), 2.2), 0.4, 35, 70, 4), -19, 'creature')
write('growl_beast', drive(pitch(seg(S['beast_angry'], 8.8, 11.9), 0.8), 1.8), -20, 'creature')
write('bone_snap', onset(seg(S['neck_snap'], 0.5, 1.3)), -19, 'creature')
write('bone_crunch', onset(S['bone_crunch']), -20, 'creature')
write('whisper_ghost', fade(seg(S['whispers_ghost'], 0.0, 12.0), 1.0, 2.0), -24, 'creature')
write('whisper_echo', fade(seg(S['whispers_echo'], 1.3, 9.2), 0.5, 1.5), -24, 'creature')

# ---------------- psychological ------------------------------------------------------------------
write('whisper_rev', fade(seg(S['whispers_echo'], 1.3, 9.2)[::-1], 0.8, 0.05), -24, 'psych')
write('laugh_far', room(lp(pitch(S['kids_laugh'], 0.9), 2000), 2.6, 0.6, 7), -25, 'psych')
write('radio', drive(bp(seg(S['static_radio'], 0.0, 6.0), 300, 3200), 1.5), -26, 'psych')

# ---------------- jumpscare stingers (original layered mixes; transient at sample 0) -----------
sub = fade(seg(lp(onset(S['hit_dramatic']), 180, 6), 0, 2.6), 0.001, 1.2)   # the deep bass body of an impact
metal = onset(seg(S['bang_metallic'], 0.0, 1.8))
smash = onset(seg(S['door_smash'], 1.0, 4.6))
clap = lp(seg(S['thunder_b'], 0.45, 4.0), 2500)

def shriek(f0=980.0, clash=1.255, hold=1.3, decay=2.5, fall=0.06, seed=0):
    """A synthesized tonal shriek, built to match the measured shape of classic jumpscare stings (not their audio): two
    bright tones a slightly sharp major third apart that beat against each other, harmonics from soft clipping, an
    instant attack, a ~1.3 s hold and a long decay, with the pitch sagging slightly as it dies like a voice running out."""
    rng = np.random.default_rng(seed)
    n = int((hold + decay) * SR); t = np.arange(n) / SR
    sag = 1.0 - fall * np.clip((t - hold * 0.6) / decay, 0, 1)
    wob = 1.0 + 0.012 * np.sin(2 * np.pi * 6.3 * t + rng.uniform(0, 6)) + 0.004 * rng.standard_normal(n).cumsum() / np.sqrt(np.arange(1, n + 1))
    y = np.zeros(n)
    for f, g in ((f0, 1.0), (f0 * clash, 0.7), (f0 * 1.007, 0.5), (f0 * 2.01, 0.25)):
        y += g * np.sin(2 * np.pi * np.cumsum(f * sag * wob) / SR)
    env = np.where(t < hold, 1.0, np.exp(-(t - hold) * 2.2 / decay))
    env *= np.minimum(1.0, t / 0.002)  # 2 ms attack: instant, but no click
    return drive(y * env / 2.45, 2.2)


# Each stinger is now SHORT and shaped like the picture: a 0.38 s rush (the creature coming at the lens), the HIT on
# the exact frame it fills the screen (RUSH seconds in), a scream that holds ~0.55 s, then it stops dead with the cut
# to black. Loud and dense: short clips levelled hot, so the hit lands far above the quiet bed.
RUSH = 0.38


def noise_rise(seconds, lo=300, hi=5000, seed=0):
    """A whoosh that accelerates into the hit: band-passed noise sweeping up, gain rising steeply."""
    rng = np.random.default_rng(seed)
    n = int(seconds * SR); t = np.linspace(0, 1, n)
    y = rng.standard_normal(n)
    out = np.zeros(n); step = SR // 50
    for a in range(0, n, step):
        f = lo * (hi / lo) ** t[a]
        out[a:a + step] = bp(y[max(0, a - 512):a + step], f * 0.7, min(f * 1.4, SR / 2 - 100))[-len(out[a:a + step]):]
    return out * t ** 3


def chitter(seconds, src, seed=0, start_rate=14, end_rate=70):
    """Clicking that speeds up as it comes at you: tiny grains of a bone crunch, denser and louder toward the hit."""
    rng = np.random.default_rng(seed)
    n = int(seconds * SR); y = np.zeros(n); t = 0.0
    while t < seconds:
        k = t / seconds
        g0 = int(rng.uniform(0, max(1, len(src) - 0.03 * SR))); grain = src[g0:g0 + int(0.018 * SR)] * np.hanning(int(0.018 * SR))
        a = int(t * SR); y[a:a + len(grain)] += grain[:len(y[a:a + len(grain)])] * (0.25 + 0.75 * k ** 2) * rng.uniform(0.6, 1.0)
        t += 1.0 / (start_rate + (end_rate - start_rate) * k ** 1.5) * rng.uniform(0.7, 1.3)
    return hp(y, 900)


def pack(x, push_db=9.0, ceiling=0.84, release=0.06):
    """A look-ahead brickwall limiter: pushes the whole stinger up so the hit stays loud for its full length instead
    of one short peak (a jumpscare has to be dense, not just spiky)."""
    y = x * 10 ** (push_db / 20)
    need = np.minimum(1.0, ceiling / (np.abs(y) + 1e-9))
    la = int(0.003 * SR)
    # min over a 3 ms look-ahead window, then a smooth release
    g = minimum_filter1d(need, size=2 * la + 1, origin=-la if la else 0)
    a = np.exp(-1.0 / (release * SR)); out = np.empty_like(g); cur = 1.0
    for i, v in enumerate(g):
        cur = v if v < cur else a * cur + (1 - a) * v
        out[i] = cur
    return y * out


def stinger(rush, body, hold=1.05, cut=0.06):
    """rush (ends at the hit), then the body starting exactly on the hit, cut off hard after `hold` seconds."""
    hit = int(RUSH * SR)
    y = np.zeros(hit + int(hold * SR))
    r = rush[-hit:] if len(rush) >= hit else np.concatenate([np.zeros(hit - len(rush)), rush])
    y[:hit] += r
    b = body[:len(y) - hit]; y[hit:hit + len(b)] += b
    y = pack(y)
    m = int(cut * SR); y[-m:] *= np.linspace(1, 0, m) ** 2   # it stops dead (60 ms, no click)
    return y


crunch = onset(S['bone_crunch'])
impact = onset(seg(S['hit_cinematic'], 0.0, 1.4), 20)
snap = onset(seg(S['neck_snap'], 0.5, 1.3))
scr_short = onset(seg(S['scream_short'], 0.3, 1.2), 14)
scr_demon = onset(seg(S['scream_demonic'], 0.0, 3.4), 18)
scr_long = onset(seg(S['scream_long'], 1.5, 5.2), 14)
beast = onset(seg(S['beast_angry'], 8.8, 11.9), 16)
roar = onset(seg(S['roar_monster'], 1.3, 4.7), 16)


def hitbody(*voices, shriek_f=None, seed=0, sub_gain=1.3):
    """Impact transient + deep sub + the voice(s), all starting on the same sample."""
    layers = [(impact, 0.0, 0.9), (sub, 0.0, sub_gain), (snap, 0.0, 0.45)] + [(vv, 0.0, g) for vv, g in voices]
    if shriek_f: layers.append((shriek(shriek_f, hold=0.8, decay=0.5, seed=seed), 0.0, 0.3))
    return mix(*layers)


# The crawler: it CLICKS as it comes (an insect noise, nothing like a scream), then a human scream bursts out of it.
write('sting_crawler', stinger(mix((chitter(RUSH, crunch, 1), 0.0, 1.0), (noise_rise(RUSH, seed=1), 0.0, 0.35)),
                               hitbody((rough(drive(pitch(scr_short, 0.82), 3.0), 0.5, seed=1), 1.0), seed=1)), -9, 'sting')
write('sting_crawler_b', stinger(mix((chitter(RUSH, crunch, 2, 20, 90), 0.0, 1.0), (noise_rise(RUSH, 200, 3000, 2), 0.0, 0.4)),
                                 hitbody((rough(drive(beast, 2.5), 0.5, seed=2), 1.0), (drive(pitch(scr_short, 1.1), 2.5), 0.45), seed=2)), -9, 'sting')
write('sting_crawler_c', stinger(mix((chitter(RUSH, crunch, 3, 10, 60), 0.0, 0.9), (noise_rise(RUSH, 500, 7000, 3), 0.0, 0.45)),
                                 hitbody((rough(drive(pitch(scr_long, 0.9), 3.0), 0.5, seed=3), 1.0), shriek_f=1180, seed=3)), -9, 'sting')
# The face: a sharp inhale is the rush (it breathes in right at the lens), then the scream.
inhale_rush = pitch(onset(seg(S['inhale'], 0.2, 1.4)), 1.25)
write('sting_face', stinger(mix((inhale_rush, 0.0, 0.8), (noise_rise(RUSH, 400, 4000, 4), 0.0, 0.3)),
                            hitbody((rough(drive(scr_demon, 3.5), 0.45, seed=4), 1.0), (drive(pitch(scr_demon, 0.78), 2.5), 0.4), shriek_f=980, seed=4)), -9, 'sting')
write('sting_face_b', stinger(noise_rise(RUSH, 300, 6000, 5) * 0.8,
                              hitbody((rough(drive(pitch(scr_short, 1.25), 3.2), 0.5, seed=5), 1.0), (drive(scr_demon, 2.0), 0.35), shriek_f=1240, seed=5)), -9, 'sting')
# The Watcher: heavy, low and human.
write('sting_approach', stinger(noise_rise(RUSH, 150, 2500, 6) * 0.9,
                                hitbody((rough(drive(pitch(scr_long, 0.86), 3.0), 0.45, seed=6), 1.0), (drive(roar, 2.0), 0.5), shriek_f=925, seed=6, sub_gain=1.5),
                                hold=1.15), -9, 'sting')
write('sting_return', stinger(mix((chitter(RUSH, crunch, 7, 30, 110), 0.0, 0.5), (noise_rise(RUSH, 150, 3500, 7), 0.0, 0.8)),
                              hitbody((rough(drive(pitch(roar, 1.15), 2.6), 0.5, seed=7), 1.0), (drive(pitch(scr_demon, 0.7), 2.5), 0.55), seed=7, sub_gain=1.5),
                              hold=1.15), -9, 'sting')

# Ambush stingers: NO rush, no warning. The hit is on the very first sample (for scares that just happen: it is
# simply there, or the camera cuts and it is already in front of the lens).
def ambush(body, hold=1.05, cut=0.06):
    y = pack(np.concatenate([body[:int(hold * SR)], np.zeros(max(0, int(hold * SR) - len(body)))]))
    m = int(cut * SR); y[-m:] *= np.linspace(1, 0, m) ** 2
    return y


write('sting_ambush', ambush(hitbody((rough(drive(pitch(scr_demon, 1.12), 3.5), 0.5, seed=8), 1.0), (drive(pitch(scr_short, 0.9), 3.0), 0.5), shriek_f=1060, seed=8)), -9, 'sting')
write('sting_ambush_b', ambush(hitbody((rough(drive(pitch(beast, 0.9), 3.0), 0.5, seed=9), 1.0), (drive(pitch(scr_long, 1.05), 3.0), 0.55), seed=9, sub_gain=1.5)), -9, 'sting')
write('sting_ambush_c', ambush(hitbody((rough(drive(pitch(roar, 1.3), 2.8), 0.5, seed=10), 1.0), (drive(pitch(scr_short, 1.35), 3.0), 0.5), shriek_f=1310, seed=10)), -9, 'sting')

short = onset(seg(S['scream_short'], 0.3, 1.2), 14)
write('sting_short', squash(mix((drive(short, 3.0), 0.0, 1.0), (metal, 0.0, 0.4)), 2.0, 1.6), -14, 'sting')
write('bass_hit', sub, -14, 'sting')

json.dump(report, open(os.path.join(OUT, 'report.json'), 'w'), indent=1)
# The game's manifest, generated so names and lengths always match the files.
ts = ['// GENERATED by scripts/build-sfx.py: do not edit by hand.',
      '/** Recorded clips in public/assets/dont-blink/audio/sfx: length (ms) and role. All CC0, see scripts/sfx-sources/CREDITS.md. */',
      'export const RECORDED = {']
for k, v in report.items():
    ts.append(f"  {k}: {{ ms: {int(v['seconds'] * 1000)}, role: '{v['role']}' }},")
ts += ['} as const;', '', 'export type RecordedId = keyof typeof RECORDED;', '']
open(os.path.join(ROOT, '..', 'src', 'agents', 'horror', 'soundBank.generated.ts'), 'w').write('\n'.join(ts))
for k, v in report.items():
    print(f"{k:16s} {v['role']:9s} {v['seconds']:6.2f}s  {v['lufs']:6.1f} LUFS  peak {v['peak_db']:5.1f} dBFS")
