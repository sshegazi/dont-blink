#!/usr/bin/env python3
"""
Renders game audio scenarios offline in headless Chrome (real engine + real Horror Agent), then
measures the mix: true peak, clipping, short-term loudness over time, and the contrast between the
silence before a jumpscare and the stinger. Writes WAV + MP3 previews and a loudness chart.

Needs the dev server on :5179 (npx vite --port 5179) and Playwright + Chrome.
Run:  python3 scripts/render-audio.py [outdir]
"""
import asyncio, base64, json, os, subprocess, sys
import numpy as np
import pyloudnorm as pyln
from playwright.async_api import async_playwright

OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/audio-renders'
SR = 44100
SEL = lambda e: ['HORROR_EVENT_SELECTED', {'eventId': e, 'reason': 'render'}]
THREAT = lambda a, b: ['THREAT_LEVEL_CHANGED', {'from': a, 'to': b, 'survivalMs': 0}]
NEAR_BLINK = ['EYES_CLOSED_CANDIDATE', {'left': 0.1, 'right': 0.1}]

SCENARIOS = {
    # 80 s of a run with no jumpscare: the room escalating (ambience, heartbeat, the Watcher arriving)
    'run_escalation': {'seconds': 80, 'seed': 4, 'steps': [
        {'at': 18, 'emit': THREAT('CALM', 'UNEASY')}, {'at': 26, 'emit': SEL('watcher_appears')},
        {'at': 38, 'emit': THREAT('UNEASY', 'DANGER')}, {'at': 44, 'emit': SEL('watcher_step')},
        {'at': 52, 'emit': NEAR_BLINK}, {'at': 60, 'emit': THREAT('DANGER', 'CRITICAL')},
        {'at': 66, 'emit': SEL('watcher_step')}]},
    'jumpscare_crawler': {'seconds': 14, 'seed': 2, 'steps': [
        {'at': 0.1, 'emit': THREAT('CALM', 'DANGER')}, {'at': 6, 'emit': SEL('crawler_rush')}]},
    'jumpscare_face': {'seconds': 16, 'seed': 3, 'steps': [
        {'at': 0.1, 'emit': THREAT('CALM', 'DANGER')}, {'at': 5, 'emit': SEL('face_reveal')}]},
    'climax_approach': {'seconds': 16, 'seed': 5, 'steps': [
        {'at': 0.1, 'emit': THREAT('CALM', 'CRITICAL')}, {'at': 0.5, 'emit': SEL('watcher_appears')},
        {'at': 4.5, 'emit': SEL('watcher_step')}, {'at': 9, 'emit': SEL('the_approach')}]},
    'jumpscare_face_reduced': {'seconds': 16, 'seed': 3, 'reduced': True, 'steps': [
        {'at': 0.1, 'emit': THREAT('CALM', 'DANGER')}, {'at': 5, 'emit': SEL('face_reveal')}]},
}
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required']


def short_term(x, win=0.4, hop=0.1):
    """Short-term loudness (LUFS-ish, K-weighted via pyloudnorm per window) over time."""
    meter = pyln.Meter(SR, block_size=win)
    out = []
    for i in range(0, len(x) - int(win * SR), int(hop * SR)):
        seg = x[i:i + int(win * SR)]
        try: v = meter.integrated_loudness(seg)
        except Exception: v = -70
        out.append(max(-70.0, v if np.isfinite(v) else -70.0))
    return np.array(out)


async def main():
    os.makedirs(OUT, exist_ok=True)
    report = {}
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=ARGS)
        pg = await b.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:5179/scripts/audio-render.html')
        await pg.wait_for_function('window.ready === true', timeout=60000)
        for name, sc in SCENARIOS.items():
            r = await pg.evaluate('(sc) => window.renderScenario(sc)', sc)
            L = np.frombuffer(base64.b64decode(r['left']), np.float32)
            R = np.frombuffer(base64.b64decode(r['right']), np.float32)
            st = np.stack([L, R], 1)
            pcm = (np.clip(st, -1, 1) * 32767).astype('<i2')
            wav = os.path.join(OUT, name + '.wav')
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-', wav], input=pcm.tobytes(), check=True)
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-b:a', '192k', os.path.join(OUT, name + '.mp3')], check=True)
            mono = st.mean(1)
            lt = short_term(mono)
            peak = 20 * np.log10(np.abs(st).max() + 1e-9)
            clipped = int((np.abs(st) >= 0.999).sum())
            # left/right balance over time shows the spatial movement
            rep = {'peak_dbfs': round(float(peak), 1), 'clipped_samples': clipped,
                   'integrated_lufs': round(float(pyln.Meter(SR).integrated_loudness(st)), 1),
                   'loudness_max': round(float(lt.max()), 1), 'status': r['status'],
                   'played': [f"{x['at']:.2f}s {x['sound']}" + (f" @({x['where']['x']:.1f},{x['where']['z']:.1f})" if x.get('where') else '') for x in r['played']]}
            stings = [x for x in r['played'] if x['sound'].startswith('sting_')]
            if stings:
                t0 = stings[0]['at']
                i0 = int(t0 / 0.1)
                rep['stinger_at'] = t0
                rep['bed_before_lufs'] = round(float(np.median(lt[max(0, i0 - 40):max(1, i0 - 8)])), 1)   # 4 s .. 0.8 s before
                rep['silence_before_lufs'] = round(float(lt[max(0, i0 - 3):max(1, i0)].mean()), 1)        # the last 0.3 s
                rep['stinger_lufs'] = round(float(lt[i0:i0 + 12].max()), 1)
                rep['contrast_db'] = round(rep['stinger_lufs'] - rep['silence_before_lufs'], 1)
            np.save(os.path.join(OUT, name + '.loudness.npy'), lt)
            report[name] = rep
            print(name, json.dumps({k: v for k, v in rep.items() if k != 'played'}))
        print('page errors:', errs[:3])
        await b.close()
    json.dump(report, open(os.path.join(OUT, 'report.json'), 'w'), indent=1)

asyncio.run(main())
