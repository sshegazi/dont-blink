import { describe, it, expect } from 'vitest';
import { EventBus } from '../src/core/eventBus';
import { FakeClock } from '../src/core/clock';
import { HorrorAgent } from '../src/agents/horror/horrorAgent';
import { ManualScheduler } from '../src/agents/horror/scheduler';
import { FlashLimiter } from '../src/agents/horror/flashLimiter';
import { HORROR_SCRIPTS, RUSH_MS, SAMPLE_MS, cueEnd, isSample, type AudioCue, type SilenceCue } from '../src/agents/horror/horrorLibrary';
import { NullAudio, type AudioOutput } from '../src/agents/horror/audio';
import { createAudio } from '../src/agents/horror/webAudioEngine';
import { EVENT_FRAMES } from '../src/ai/kb/eventFrames';
import type { BusRecord } from '../src/core/eventBus';
import type { SoundId } from '../src/agents/horror/horrorLibrary';
import type { Where } from '../src/agents/horror/audio';

class RecordingAudio implements AudioOutput {
  played: { sound: SoundId; gain: number; durationMs: number; where?: Where }[] = [];
  stopped: SoundId[] = [];
  ambient: number[] = [];
  tension: number[] = [];
  silences: number[] = [];
  play(sound: SoundId, gain: number, durationMs: number, where?: Where) {
    this.played.push({ sound, gain, durationMs, where });
    return () => { this.stopped.push(sound); };
  }
  setAmbient(level: number) { this.ambient.push(level); }
  setTension(level: number) { this.tension.push(level); }
  silence(ms: number) { this.silences.push(ms); }
  setMaster() {}
  unlock() {}
  status = 'ready' as const;
  preload() { return Promise.resolve(); }
  get lastAmbient() { return this.ambient[this.ambient.length - 1]; }
}

function setup(opts: { reduced?: boolean; maxFlashes?: number } = {}) {
  const sched = new ManualScheduler();
  const clock = new FakeClock();
  const bus = new EventBus(() => clock.now());
  const audio = new RecordingAudio();
  let survival = 0;
  let reduced = opts.reduced ?? false;
  const agent = new HorrorAgent(bus, {
    survivalMs: () => survival, audio, scheduler: sched, clock,
    effects: () => ({ reduced }), ambience: false,
    settings: { intensityScale: 1, maxFlashesPerSecond: opts.maxFlashes ?? 3 },
  });
  const events: BusRecord[] = [];
  bus.onAny((r) => events.push(r));
  /** Moves real time, survival time and the flash clock together. */
  const advance = (ms: number) => {
    for (let left = ms; left > 0; left -= 10) {
      const step = Math.min(10, left);
      clock.advance(step); survival += step; sched.advance(step);
    }
  };
  const startRun = () => bus.emit('PHASE_CHANGED', { from: 'COUNTDOWN', to: 'ACTIVE' });
  const select = (eventId: string) => bus.emit('HORROR_EVENT_SELECTED', { eventId, reason: 'test' });
  const names = () => events.map((e) => e.name);
  return { agent, bus, audio, sched, advance, startRun, select, events, names, setReduced: (r: boolean) => { reduced = r; } };
}

/** An event's script and every one of its takes: all of them must obey the library's rules. */
const versions = (id: string) => { const sc = HORROR_SCRIPTS[id]!; return [sc, ...(sc.takes ?? [])]; };

describe('Horror library (events are data)', () => {
  it('has exactly one script for every event frame, and nothing else', () => {
    expect(Object.keys(HORROR_SCRIPTS).sort()).toEqual(EVENT_FRAMES.map((f) => f.id).sort());
  });
  it('every cue (normal and reduced) starts and ends inside its event duration', () => {
    for (const f of EVENT_FRAMES) {
      for (const sc of versions(f.id)) for (const c of [...sc.cues, ...(sc.reduced ?? [])]) {
        expect(c.atMs, `${f.id} start`).toBeGreaterThanOrEqual(0);
        expect(cueEnd(c), `${f.id} end`).toBeLessThanOrEqual(f.durationMs);
      }
    }
  });
  it('recorded clips are never asked to play longer than they are (they may be cut short with a fade)', () => {
    for (const f of EVENT_FRAMES) for (const sc of versions(f.id)) for (const c of [...sc.cues, ...(sc.reduced ?? [])]) {
      if (c.kind === 'audio' && isSample(c.sound)) {
        expect(c.durationMs, `${f.id} ${c.sound}`).toBeLessThanOrEqual(SAMPLE_MS[c.sound]);
        expect(c.durationMs, `${f.id} ${c.sound}`).toBeGreaterThan(0);
      }
    }
  });
  it('every jumpscare (every take): silence, then the stinger and the rush together, the hit flash RUSH_MS later, then silence', () => {
    for (const id of ['crawler_rush', 'face_reveal', 'the_approach', 'the_return']) {
     const script = HORROR_SCRIPTS[id]!;
     for (const version of script.takes ?? [script]) {
      const cues = version.cues;
      const sting = cues.find((c): c is AudioCue => c.kind === 'audio' && c.sound.startsWith('sting_'))!;
      const quiet = cues.filter((c): c is SilenceCue => c.kind === 'silence' && c.atMs < sting.atMs);
      expect(quiet.length, id).toBe(1);
      expect(quiet[0]!.atMs + (quiet[0] as { durationMs: number }).durationMs, `${id}: the silence ends exactly as it hits`).toBe(sting.atMs);
      if (id !== 'the_return') {
        const whisper = cues.find((c) => c.kind === 'audio' && c.sound === 'whisper' && c.atMs < quiet[0]!.atMs);
        expect(whisper, `${id}: a whisper before the silence`).toBeDefined();
      }
      const scare = cues.find((c) => c.kind === 'visual' && c.effect === 'scare')!;
      expect(scare.atMs, `${id}: picture and sound together`).toBe(sting.atMs);
      // the stinger's hit is RUSH_MS in (scripts/build-sfx.py): the red flash lands on it
      expect(cues.some((c) => c.kind === 'visual' && c.flash && c.atMs === sting.atMs + RUSH_MS), id).toBe(true);
      // a second or so of screaming in your face (the grin widening), then gone into abrupt silence and black
      expect(sting.durationMs).toBeLessThanOrEqual(1600);
      const after = cues.filter((c): c is SilenceCue => c.kind === 'silence' && c.atMs > sting.atMs);
      expect(after.length, `${id}: silence when it is gone`).toBe(1);
      expect(after[0]!.atMs).toBe(sting.atMs + sting.durationMs);
      expect(cues.some((c) => c.kind === 'visual' && c.effect === 'blackout' && c.atMs === sting.atMs + sting.durationMs), id).toBe(true);
     }
    }
  });
  it('the ambush scares give NO warning: no silence or whisper before the hit, which lands with a flash and the radiant glow', () => {
    for (const id of ['ambush', 'cam_ambush']) {
      const script = HORROR_SCRIPTS[id]!;
      expect(script.takes!.length, id).toBeGreaterThanOrEqual(2);
      for (const version of script.takes!) {
        const cues = version.cues;
        const sting = cues.find((c): c is AudioCue => c.kind === 'audio' && c.sound.startsWith('sting_ambush'))!;
        expect(cues.some((c) => c.kind === 'silence' && c.atMs < sting.atMs), id).toBe(false);
        expect(cues.some((c) => c.kind === 'audio' && c.sound === 'whisper'), id).toBe(false);
        expect(cues.some((c) => c.kind === 'visual' && c.flash && c.atMs === sting.atMs), id).toBe(true);
        expect(cues.some((c) => c.kind === 'visual' && c.effect === 'radiance' && c.atMs === sting.atMs), id).toBe(true);
        expect(cues.some((c) => c.kind === 'visual' && c.effect === 'blackout' && c.atMs === sting.atMs + sting.durationMs), id).toBe(true);
      }
    }
    // the camera cut: CAM 02 comes on and the creature is already in front of it before it screams
    const cut = HORROR_SCRIPTS.cam_ambush!.takes![0]!.cues;
    expect(cut.find((c) => c.kind === 'visual' && c.effect === 'cam2')!.atMs).toBe(0);
    expect(cut.find((c) => c.kind === 'visual' && c.effect === 'ambush_crawler')!.atMs).toBe(0);
  });
  it('the camera tour cuts through the other cameras, and back on CAM 01 the Watcher has come one step closer', () => {
    for (const version of HORROR_SCRIPTS.cam_tour!.takes!) {
      const cams = version.cues.filter((c) => c.kind === 'visual' && ['cam3', 'cam4', 'cam5'].includes(c.effect));
      expect(cams.length).toBeGreaterThanOrEqual(2);
      const lastCut = Math.max(...cams.map((c) => c.atMs + (c as { durationMs: number }).durationMs));
      expect(version.cues.some((c) => c.kind === 'scene' && c.watcher === 'closer' && c.atMs === lastCut)).toBe(true);
    }
    // a take that returns to the same room finds the figure closer and facing you
    const back = HORROR_SCRIPTS.cam_tour!.takes![1]!.cues.filter((c) => c.kind === 'visual' && c.effect === 'cam4') as { pose?: number }[];
    expect(back.map((c) => c.pose)).toEqual([2, 3]);
  });
  it('the radiant glow only ever comes with a flash at the same moment', () => {
    for (const f of EVENT_FRAMES) for (const sc of versions(f.id)) for (const c of sc.cues) {
      if (c.kind === 'visual' && c.effect === 'radiance') {
        expect(sc.cues.some((x) => x.kind === 'visual' && x.flash && x.atMs === c.atMs), f.id).toBe(true);
      }
    }
  });
  it('scares come in several takes with different stingers, and the agent never repeats a take back to back', () => {
    for (const id of ['crawler_rush', 'face_reveal']) {
      const takes = HORROR_SCRIPTS[id]!.takes!;
      expect(takes.length).toBeGreaterThanOrEqual(2);
      const stings = takes.map((t) => t.cues.flatMap((c) => (c.kind === 'audio' && c.sound.startsWith('sting_') ? [c.sound] : []))[0]);
      expect(new Set(stings).size, id).toBe(takes.length);
    }
    const h = setup();
    const seen: number[] = [];
    for (let i = 0; i < 12; i++) {
      h.startRun();
      h.select('crawler_rush');
      seen.push(h.agent.getSnapshot().visuals.find((v) => v.effect === 'crawler')!.take);
      h.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    }
    for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1]);
    expect(new Set(seen).size).toBe(3);
  });
  it('only intensity 2 and 3 events flash, and no script flashes more than 3 times in any second', () => {
    for (const f of EVENT_FRAMES) for (const sc of versions(f.id)) {
      const times = sc.cues.filter((c) => c.kind === 'visual' && c.flash).map((c) => c.atMs);
      if (f.intensity === 1) expect(times, f.id).toEqual([]);
      for (const t of times) expect(times.filter((u) => u >= t && u < t + 1000).length, f.id).toBeLessThanOrEqual(3);
    }
  });
  it('reduced scripts never flash and never hit (no impact sample)', () => {
    for (const f of EVENT_FRAMES) for (const sc of versions(f.id)) {
      const r = sc.reduced ?? [];
      expect(r.some((c) => c.kind === 'visual' && c.flash), f.id).toBe(false);
      expect(r.some((c) => c.kind === 'audio' && c.sound === 'impact'), f.id).toBe(false);
    }
  });
  it('every event that flashes or screams has a reduced version', () => {
    for (const f of EVENT_FRAMES) for (const sc of versions(f.id)) {
      const c = sc.cues;
      const intense = c.some((x) => (x.kind === 'visual' && x.flash) || (x.kind === 'audio' && (x.sound === 'scream' || x.sound === 'screech' || x.sound === 'impact' || x.sound.startsWith('sting_'))));
      if (intense) expect(sc.reduced, f.id).toBeDefined();
    }
  });
});

describe('Flash limiter (sliding 1 s window)', () => {
  it('allows 3 flashes in a second and denies the 4th', () => {
    const l = new FlashLimiter(3);
    expect([0, 100, 200, 300].map((t) => l.tryFlash(t))).toEqual([true, true, true, false]);
  });
  it('is a sliding window, not per calendar second', () => {
    const l = new FlashLimiter(3);
    [900, 950, 990].forEach((t) => l.tryFlash(t));
    expect(l.tryFlash(1100)).toBe(false); // 900, 950, 990 are all within 1 s of 1100
    expect(l.tryFlash(1900)).toBe(true);  // 900 has left the window
  });
  it('never allows more than N in ANY window over a long random burst', () => {
    const l = new FlashLimiter(3);
    const allowed: number[] = [];
    let t = 0;
    for (let i = 0; i < 2000; i++) { t += Math.floor(Math.random() * 200); if (l.tryFlash(t)) allowed.push(t); }
    for (const a of allowed) expect(allowed.filter((b) => b >= a && b < a + 1000).length).toBeLessThanOrEqual(3);
  });
  it('a limit of 0 disables flashes entirely', () => {
    expect(new FlashLimiter(0).tryFlash(0)).toBe(false);
  });
});

describe('Horror Agent: execution', () => {
  it('plays a selected event: STARTED, its cues, then COMPLETED after the frame duration', () => {
    const h = setup();
    h.startRun();
    h.select('unfold');
    expect(h.names()).toContain('HORROR_EVENT_STARTED');
    expect(h.agent.getSnapshot().visuals.map((v) => v.effect)).toEqual(['unfold']);
    h.advance(700);
    expect(h.audio.played.map((p) => p.sound)).toEqual(['bone_crunch']);   // the first joint
    expect(h.audio.played[0]!.where?.from.z).toBeLessThan(0);            // in front, down the corridor
    h.advance(4280);
    expect(h.names()).not.toContain('HORROR_EVENT_COMPLETED');
    h.advance(30);
    expect(h.events.find((e) => e.name === 'HORROR_EVENT_COMPLETED')?.payload).toEqual({ eventId: 'unfold', cancelled: false });
    expect(h.agent.getSnapshot()).toMatchObject({ current: null, visuals: [] });
  });
  it('the approach runs in order: darkness, the Watcher closer at each flash, the lunge with a scream, then gone', () => {
    const h = setup();
    h.startRun();
    h.select('the_approach');
    expect(h.agent.getSnapshot().scene.dark).toBe(0.9);
    const steps = h.audio.played.find((p) => p.sound === 'footsteps')!;
    expect(steps.where!.from.z).toBeLessThan(steps.where!.to!.z);   // coming closer
    h.advance(550);  expect(h.agent.getSnapshot().scene.watcher).toBe(2);
    h.advance(700);  expect(h.agent.getSnapshot().scene.watcher).toBe(3);
    h.advance(700);  expect(h.agent.getSnapshot().scene.watcher).toBe(4);
    h.advance(350);  expect(h.audio.silences).toEqual([350]);       // 2.25 s: silence before it hits
    h.advance(350);  expect(h.agent.getSnapshot().visuals.map((v) => v.effect)).toEqual(expect.arrayContaining(['approach', 'scare']));
    expect(h.audio.played.map((p) => p.sound)).toContain('sting_approach');
    expect(h.agent.getSnapshot().flashes.shown).toBe(3);             // it is rushing at the lens...
    h.advance(400);  expect(h.agent.getSnapshot().flashes.shown).toBe(4); // ...and hits: one red flash
    h.advance(1150); expect(h.agent.getSnapshot().visuals.map((v) => v.effect)).toContain('blackout');
    expect(h.audio.silences).toEqual([350, 600]);                   // and gone, into silence
    h.advance(800);  expect(h.agent.getSnapshot()).toMatchObject({ current: null, scene: { watcher: 0, dark: 0.45 } });
  });
  it('the face in the dark: wet breathing in front, an inhale right beside you, a whisper, silence, then the scream', () => {
    const h = setup();
    h.startRun();
    h.select('face_reveal');
    expect(h.agent.getSnapshot().visuals.map((v) => v.effect)).toEqual(['lowlight']);
    h.advance(3550);
    expect(h.audio.played.map((p) => p.sound)).toEqual(['breath_wet', 'inhale', 'whisper']);
    const inhale = h.audio.played[1]!.where!.from;
    expect(Math.hypot(inhale.x, inhale.z)).toBeLessThan(1);         // right beside the player
    expect(inhale.x).toBeLessThan(0);                                // on the left
    expect(h.audio.silences).toEqual([400]);
    h.advance(100);
    expect(h.audio.played.at(-1)?.sound).toMatch(/^sting_face/);
    expect(h.agent.getSnapshot().visuals.map((v) => v.effect)).toEqual(expect.arrayContaining(['lowlight', 'scare']));
    h.advance(400);
    expect(h.agent.getSnapshot().visuals.map((v) => v.effect)).toEqual(expect.arrayContaining(['lowlight', 'scare', 'jolt']));
  });
  it('the false alarm builds and then cuts to silence: nothing appears', () => {
    const h = setup();
    h.startRun();
    h.select('false_alarm');
    expect(h.audio.lastAmbient).toBeGreaterThan(1);
    h.advance(4050);
    expect(h.audio.silences).toEqual([500]);
    expect(h.agent.getSnapshot().visuals).toEqual([]);
    expect(h.agent.getSnapshot().scene.watcher).toBe(0);
  });
  it('plays every event in the library without errors', () => {
    for (const f of EVENT_FRAMES) {
      const h = setup();
      h.startRun();
      h.select(f.id);
      h.advance(f.durationMs + 10);
      expect(h.agent.getSnapshot().log.at(-1), f.id).toMatchObject({ eventId: f.id, outcome: 'played' });
    }
  });
  it('restores the drone after an ambient-changing event', () => {
    const h = setup();
    h.startRun();
    const before = h.audio.lastAmbient;
    h.select('whisper');
    expect(h.audio.lastAmbient).toBe(0.5);
    h.advance(3510);
    expect(h.audio.lastAmbient).toBe(before);
  });
  it('raises the drone with the threat level', () => {
    const h = setup();
    h.startRun();
    const calm = h.audio.lastAmbient!;
    h.bus.emit('THREAT_LEVEL_CHANGED', { from: 'CALM', to: 'CRITICAL', survivalMs: 75_000 });
    expect(h.audio.lastAmbient!).toBeGreaterThan(calm);
  });
});

describe('Horror Agent: the persistent scene (the Watcher and the darkness)', () => {
  const scenes = (h: ReturnType<typeof setup>) => h.events.filter((e) => e.name === 'SCENE_CHANGED').map((e) => e.payload);
  it('the Watcher appears at the far end and STAYS there', () => {
    const h = setup();
    h.startRun();
    h.select('watcher_appears'); h.advance(200);
    expect(h.agent.getSnapshot().scene.watcher).toBe(1);
    h.advance(30_000);
    expect(h.agent.getSnapshot().scene.watcher).toBe(1);
    expect(scenes(h)).toEqual([{ watcher: 1, dark: 0 }]);
  });
  it('each step brings it one closer, never closer than 3 outside the climax', () => {
    const h = setup();
    h.startRun();
    for (let i = 0; i < 5; i++) { h.select('watcher_step'); h.advance(15_000); }
    expect(scenes(h).map((x) => (x as { watcher: number }).watcher)).toEqual([1, 2, 3]);
  });
  it('the darkness persists after the event that caused it', () => {
    const h = setup();
    h.startRun();
    h.select('darken'); h.advance(20_000);
    expect(h.agent.getSnapshot().scene.dark).toBe(0.55);
  });
  it('ending the run mid-approach: stops the sounds, cancels what is pending, resets the scene', () => {
    const h = setup();
    h.startRun();
    h.select('the_approach');
    h.advance(1500);                     // Watcher at 3, lunge and scream still pending
    h.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    expect(h.audio.stopped).toEqual(expect.arrayContaining(['footsteps', 'growl_deep']));
    h.advance(6000);
    expect(h.audio.played.map((p) => p.sound)).not.toContain('sting_approach');
    expect(h.agent.getSnapshot().scene).toEqual({ watcher: 0, dark: 0 });
    expect(scenes(h).at(-1)).toEqual({ watcher: 0, dark: 0 });
    expect(h.sched.pending()).toBe(0);
  });
  it('each run starts with an empty corridor and the light normal', () => {
    const h = setup();
    h.startRun();
    h.select('watcher_appears'); h.advance(4000);
    h.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    h.startRun();
    expect(h.agent.getSnapshot().scene).toEqual({ watcher: 0, dark: 0 });
  });
});

describe('Horror Agent: it moves when your eyes close', () => {
  const nearBlink = (h: ReturnType<typeof setup>) => h.bus.emit('EYES_CLOSED_CANDIDATE', { left: 0.1, right: 0.1 } as never);
  it('a near-blink brings the Watcher one step closer, with a glitch and static', () => {
    const h = setup();
    h.startRun();
    h.select('watcher_appears'); h.advance(5000);
    nearBlink(h);
    expect(h.agent.getSnapshot().scene.watcher).toBe(2);
    expect(h.agent.getSnapshot().visuals.map((v) => v.effect)).toEqual(['glitch']);
    expect(h.audio.played.at(-1)?.sound).toBe('static');
    expect(h.agent.getSnapshot().log.at(-1)).toMatchObject({ eventId: 'near_blink', outcome: 'played' });
  });
  it('does nothing when the corridor is empty, during an event, or more often than every 6 s', () => {
    const h = setup();
    h.startRun();
    nearBlink(h);
    expect(h.agent.getSnapshot().scene.watcher).toBe(0);           // nothing there to move
    h.select('watcher_appears'); h.advance(200);
    nearBlink(h);
    expect(h.agent.getSnapshot().scene.watcher).toBe(1);           // an event is playing
    h.advance(4900);
    nearBlink(h); expect(h.agent.getSnapshot().scene.watcher).toBe(2);
    h.advance(3000);
    nearBlink(h); expect(h.agent.getSnapshot().scene.watcher).toBe(2); // too soon
    h.advance(3100);
    nearBlink(h); expect(h.agent.getSnapshot().scene.watcher).toBe(3);
    h.advance(7000);
    nearBlink(h); expect(h.agent.getSnapshot().scene.watcher).toBe(3); // closest it gets before the climax
  });
});

describe('Horror Agent: safety rules', () => {
  it('rejects a second event while one is playing', () => {
    const h = setup();
    h.startRun();
    h.select('silence');
    h.select('whisper');
    expect(h.events.filter((e) => e.name === 'HORROR_EVENT_STARTED')).toHaveLength(1);
    expect(h.agent.getSnapshot().log.at(-1)).toMatchObject({ eventId: 'whisper', outcome: 'rejected' });
  });
  it('rejects an event that is still cooling down', () => {
    const h = setup();
    h.startRun();
    h.select('watcher_step');          // cooldown 14 s
    h.advance(5000);
    h.select('watcher_step');
    expect(h.agent.getSnapshot().log.at(-1)?.outcome).toBe('rejected');
    h.advance(9100);
    h.select('watcher_step');
    expect(h.agent.getSnapshot().current?.eventId).toBe('watcher_step');
  });
  it('ignores selections outside a run', () => {
    const h = setup();
    h.select('the_approach');
    expect(h.names()).not.toContain('HORROR_EVENT_STARTED');
  });
  it('tracking loss cancels the event, stops its sound, silences the room, and blocks new events', () => {
    const h = setup();
    h.startRun();
    h.select('whisper');
    h.bus.emit('TRACKING_LOST', { reason: 'no_face' });
    expect(h.events.find((e) => e.name === 'HORROR_EVENT_COMPLETED')?.payload).toEqual({ eventId: 'whisper', cancelled: true });
    expect(h.audio.stopped).toContain('whisper');
    expect(h.audio.lastAmbient).toBe(0);
    h.select('footsteps');
    expect(h.agent.getSnapshot().current).toBeNull();
    h.bus.emit('FACE_DETECTED', { confidence: 1 });
    expect(h.audio.lastAmbient).toBeGreaterThan(0);
    h.select('footsteps');
    expect(h.agent.getSnapshot().current?.eventId).toBe('footsteps');
  });
  it('a blink plays the elimination sound and leaves nothing running', () => {
    const h = setup();
    h.startRun();
    h.select('distorted_voice');
    h.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    expect(h.audio.stopped).toContain('voice');
    expect(h.agent.getSnapshot()).toMatchObject({ active: false, current: null, visuals: [] });
    expect(h.audio.played.at(-1)?.sound).toBe('flatline');
  });
  it('flashes go through the limiter: the flicker shows its 3 flashes at the default limit', () => {
    const h = setup();
    h.startRun();
    h.select('flicker'); h.advance(3000);
    expect(h.agent.getSnapshot().flashes).toEqual({ shown: 3, softened: 0 });
  });
  it('denied flashes are softened, not skipped (limit 1 per second)', () => {
    const h = setup({ maxFlashes: 1 });
    h.startRun();
    h.select('flicker'); h.advance(3000);   // flashes at 0.6, 1.15, 2.1 s: the 1.15 one is inside the window
    expect(h.agent.getSnapshot().flashes).toEqual({ shown: 2, softened: 1 });
  });
  it('the flash limit is global across events', () => {
    const h = setup({ maxFlashes: 1 });
    h.startRun();
    h.select('crawler_rush'); h.advance(2100);   // the hit flash at 1650 + 380 ms
    h.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    h.startRun();
    h.select('flicker'); h.advance(700);         // flash at 600 ms of this event, 650 ms after the last one
    expect(h.agent.getSnapshot().flashes.softened).toBe(1);
  });
  it('reduced effects: the crawler has no flashes, no colour break and a much quieter stinger; it plays soft', () => {
    const full = setup();
    full.startRun(); full.select('crawler_rush'); full.advance(2100);
    const soft = setup({ reduced: true });
    soft.startRun(); soft.select('crawler_rush'); soft.advance(2100);
    expect(soft.agent.getSnapshot().flashes.shown).toBe(0);
    expect(soft.agent.getSnapshot().visuals.map((v) => v.effect)).not.toContain('scare');
    const sting = (x: typeof full) => x.audio.played.find((p) => p.sound.startsWith('sting_crawler'))!.gain;
    expect(sting(soft)).toBeLessThan(sting(full) / 2);
    expect(soft.agent.getSnapshot().visuals.find((v) => v.effect === 'crawler')?.variant).toBe('soft');
  });
});

describe('Horror Agent: operator preview', () => {
  it('plays an event outside a run without telling the bus, then restores the scene', () => {
    const h = setup();
    expect(h.agent.preview('watcher_appears')).toBe(true);
    h.advance(300);
    expect(h.agent.getSnapshot().scene.watcher).toBe(1);
    h.advance(3500 + 2600);
    expect(h.names().filter((n) => n.startsWith('HORROR') || n === 'SCENE_CHANGED')).toEqual([]);
    expect(h.agent.getSnapshot().log.at(-1)?.outcome).toBe('preview');
    expect(h.agent.getSnapshot().scene.watcher).toBe(0);
  });
  it('is refused during a run', () => {
    const h = setup();
    h.startRun();
    expect(h.agent.preview('whisper')).toBe(false);
  });
});

describe('Audio engine', () => {
  it('falls back to silence when the browser has no Web Audio (jsdom)', () => {
    const a = createAudio();
    expect(a).toBeInstanceOf(NullAudio);
    expect(() => a.play('scream', 1, 100)()).not.toThrow();
  });
});
