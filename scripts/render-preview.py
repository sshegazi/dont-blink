#!/usr/bin/env python3
"""
Renders a preview VIDEO (picture + sound, in sync) of the jumpscares, straight from the real game code:

  1. the audio is rendered offline by the real Web Audio engine driven by the real Horror Agent
     (scripts/audio-render.html), which also records the visual timeline the agent produced (every visual
     cue with its take and start time, and every scene change);
  2. the picture is rendered frame by frame by the real 3D feed (src/ui/horror3d/engine.ts), shown exactly that
     timeline through the dev-only debugShow();
  3. ffmpeg joins them.

Each clip plays one event in one specific take (the script searches seeds until the agent picks that take).

Needs the dev server on :5179 (npx vite --port 5179) and Playwright + Chrome.
Run:  python3 scripts/render-preview.py [out.mp4] [fps]
"""
import asyncio, base64, os, shutil, subprocess, sys
import numpy as np
from playwright.async_api import async_playwright

OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/preview/jumpscares.mp4'
FPS = int(sys.argv[2]) if len(sys.argv) > 2 else 25
SR = 44100
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
        '--autoplay-policy=no-user-gesture-required']
DUR = {'crawler_rush': 3800, 'face_reveal': 5700, 'the_approach': 4900, 'the_return': 4100, 'surge': 2600, 'ambush': 2800, 'cam_ambush': 3400, 'standoff': 4800, 'cam_tour': 4200}
CLIPS = [c for c in [('cam_tour', 0), ('cam_tour', 1), ('cam_tour', 2), ('standoff', 0), ('cam_ambush', 0), ('crawler_rush', 0), ('ambush', 0), ('face_reveal', 0), ('cam_ambush', 1),
         ('crawler_rush', 1), ('cam_ambush', 2), ('ambush', 1), ('the_return', 0), ('crawler_rush', 2), ('ambush', 2), ('face_reveal', 1),
         ('surge', 0), ('the_approach', 0)] if not os.environ.get('ONLY') or c[0] in os.environ['ONLY']]
LEAD, TAIL = 1.5, 1.0
WORK = '/tmp/preview/frames'
SETUP = """async () => {
  const g = await import('/src/game.ts'); const r = await import('/src/runtime.ts');
  window.__g = g.game; window.__r = r;
  setInterval(() => g.game.bus.emit('EYES_OPEN', { left: 0.1, right: 0.1, confidence: 1 }), 100);
  g.game.go('REGISTRATION'); g.game.setParticipant('Preview'); g.game.go('CALIBRATION'); g.game.go('COUNTDOWN');
}"""
SHOW = """([scene, visuals]) => { const e = window.__feeds.at(-1);
  e.debugShow({ scene, visuals, paused: false }, 0); }"""


def scenario(event, seed):
    t = LEAD
    return {'seconds': t + DUR[event] / 1000 + TAIL, 'seed': seed, 'steps': [
        {'at': 0.1, 'emit': ['THREAT_LEVEL_CHANGED', {'from': 'CALM', 'to': 'CRITICAL', 'survivalMs': 0}]},
        {'at': t, 'emit': ['HORROR_EVENT_SELECTED', {'eventId': event, 'reason': 'preview'}]}]}


async def main():
    shutil.rmtree(WORK, ignore_errors=True); os.makedirs(WORK)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=ARGS)
        # ---- 1. audio + the visual timeline ----
        async def audio_page():
            pg_ = await b.new_page()
            await pg_.goto('http://localhost:5179/scripts/audio-render.html')
            await pg_.wait_for_function('window.ready === true', timeout=60000)
            return pg_
        ap = await audio_page()
        clips = []
        for event, take in CLIPS:
            for seed in range(1, 80):
                try:   # an offline render now and then never resolves: give up on it and use a fresh page
                    r = await asyncio.wait_for(ap.evaluate('(sc) => window.renderScenario(sc)', scenario(event, seed)), 40)
                except asyncio.TimeoutError:
                    print(f'  {event} seed {seed}: render hung, retrying on a fresh page')
                    await ap.close(); ap = await audio_page()
                    continue
                takes = {v['take'] for v in r['visuals']}
                if take in takes or (not takes and take == 0):
                    break
            else:
                raise SystemExit(f'no seed gives {event} take {take}')
            L = np.frombuffer(base64.b64decode(r['left']), np.float32)
            R = np.frombuffer(base64.b64decode(r['right']), np.float32)
            clips.append({'event': event, 'take': take, 'audio': np.stack([L, R], 1), 'visuals': r['visuals'], 'scenes': r['scenes'],
                          'seconds': scenario(event, 1)['seconds'], 'played': r['played']})
            print(f'{event} take {take}: seed {seed}, sounds', [x['sound'] for x in r['played'] if x['sound'].startswith('sting')])
        await ap.close()
        # ---- 2. the picture, frame by frame ----
        pg = await b.new_page(viewport={'width': 1280, 'height': 720})
        await pg.goto('http://localhost:5179/'); await pg.wait_for_timeout(2500)
        await pg.evaluate(SETUP); await pg.evaluate('() => window.__r.orchestrator.setHold(true)'); await pg.wait_for_timeout(6000)
        n = 0
        for c in clips:
            frames = int(round(c['seconds'] * FPS))
            for i in range(frames):
                t = i * 1000 / FPS
                vis = [dict(v, ageMs=t - v['startMs']) for v in c['visuals'] if v['startMs'] <= t < v['startMs'] + v['durationMs']]
                scene = {'watcher': 0, 'dark': 0.3}
                for s in c['scenes']:
                    if s['atMs'] <= t: scene = {'watcher': s['watcher'], 'dark': s['dark']}
                await pg.evaluate(SHOW, [scene, vis])
                if os.environ.get('PROBE'):
                    print(n, round(t), [(v['effect'], round(v['ageMs'])) for v in vis if v['effect'] in ('scare', 'flash', 'crawler')],
                          await pg.evaluate("() => { const e = window.__feeds.at(-1); const p = new e.lastHead.constructor(); e.crawler.head.getWorldPosition(p); return [p.x, p.y, p.z].map(v => v.toFixed(2)).join(','); }"))
                await pg.screenshot(path=f'{WORK}/{n:05d}.jpg', type='jpeg', quality=88)
                n += 1
            print('rendered', c['event'], c['take'], frames, 'frames')
        await b.close()
    # ---- 3. join ----
    audio = []
    for c in clips:
        want = int(round(c['seconds'] * FPS)) * SR // FPS
        a = c['audio'][:want]
        audio.append(np.concatenate([a, np.zeros((want - len(a), 2), np.float32)]))
    pcm = (np.clip(np.concatenate(audio), -1, 1) * 32767).astype('<i2')
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    wav = OUT.replace('.mp4', '.wav')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-', wav], input=pcm.tobytes(), check=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-framerate', str(FPS), '-i', f'{WORK}/%05d.jpg', '-i', wav,
                    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k',
                    '-shortest', OUT], check=True)
    print('wrote', OUT)

asyncio.run(main())
