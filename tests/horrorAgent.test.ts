import { describe, it, expect } from 'vitest';
import { EventBus } from '../src/core/eventBus';
import { FakeClock } from '../src/core/clock';
import { HorrorAgent } from '../src/agents/horror/horrorAgent';
import { ManualScheduler } from '../src/agents/horror/scheduler';
import { FlashLimiter } from '../src/agents/horror/flashLimiter';
import { HORROR_SCRIPTS, SAMPLE_MS, cueEnd, isSample } from '../src/agents/horror/horrorLibrary';
import { NullAudio, type AudioOutput } from '../src/agents/horror/audio';
import { createAudio } from '../src/agents/horror/webAudioEngine';
import { EVENT_FRAMES } from '../src/ai/kb/eventFrames';
import type { BusRecord } from '../src/core/eventBus';
import type { SoundId } from '../src/agents/horror/horrorLibrary';

class RecordingAudio implements AudioOutput {
  played: { sound: SoundId; gain: number; durationMs: number }[] = [];
  stopped: SoundId[] = [];
  ambient: number[] = [];
  play(sound: SoundId, gain: number, durationMs: number) {
    this.played.push({ sound, gain, durationMs });
    return () => { this.stopped.push(sound); };
  }
  setAmbient(level: number) { this.ambient.push(level); }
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
    effects: () => ({ reduced }),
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

describe('Horror library (events are data)', () => {
  it('has exactly one script for every event frame, and nothing else', () => {
    expect(Object.keys(HORROR_SCRIPTS).sort()).toEqual(EVENT_FRAMES.map((f) => f.id).sort());
  });
  it('every cue (normal and reduced) starts and ends inside its event duration', () => {
    for (const f of EVENT_FRAMES) {
      const sc = HORROR_SCRIPTS[f.id]!;
      for (const c of [...sc.cues, ...(sc.reduced ?? [])]) {
        expect(c.atMs, `${f.id} start`).toBeGreaterThanOrEqual(0);
        expect(cueEnd(c), `${f.id} end`).toBeLessThanOrEqual(f.durationMs);
      }
    }
  });
  it('recorded samples are given their real length', () => {
    for (const f of EVENT_FRAMES) for (const c of HORROR_SCRIPTS[f.id]!.cues) {
      if (c.kind === 'audio' && isSample(c.sound)) expect(c.durationMs, `${f.id} ${c.sound}`).toBe(SAMPLE_MS[c.sound]);
    }
  });
  it('only intensity 2 and 3 events flash, and no script flashes more than 3 times in any second', () => {
    for (const f of EVENT_FRAMES) {
      const times = HORROR_SCRIPTS[f.id]!.cues.filter((c) => c.kind === 'visual' && c.flash).map((c) => c.atMs);
      if (f.intensity === 1) expect(times, f.id).toEqual([]);
      for (const t of times) expect(times.filter((u) => u >= t && u < t + 1000).length, f.id).toBeLessThanOrEqual(3);
    }
  });
  it('reduced scripts never flash and never hit (no impact sample)', () => {
    for (const f of EVENT_FRAMES) {
      const r = HORROR_SCRIPTS[f.id]!.reduced ?? [];
      expect(r.some((c) => c.kind === 'visual' && c.flash), f.id).toBe(false);
      expect(r.some((c) => c.kind === 'audio' && c.sound === 'impact'), f.id).toBe(false);
    }
  });
  it('every event that flashes or screams has a reduced version', () => {
    for (const f of EVENT_FRAMES) {
      const c = HORROR_SCRIPTS[f.id]!.cues;
      const intense = c.some((x) => (x.kind === 'visual' && x.flash) || (x.kind === 'audio' && (x.sound === 'scream' || x.sound === 'screech' || x.sound === 'impact')));
      if (intense) expect(HORROR_SCRIPTS[f.id]!.reduced, f.id).toBeDefined();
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
    h.select('gate_rattle');
    expect(h.names()).toContain('HORROR_EVENT_STARTED');
    expect(h.agent.getSnapshot().visuals.map((v) => v.effect)).toEqual(['rattle']);
    expect(h.audio.played.map((p) => p.sound)).toEqual(['latch']);
    h.advance(1790);
    expect(h.names()).not.toContain('HORROR_EVENT_COMPLETED');
    h.advance(20);
    expect(h.events.find((e) => e.name === 'HORROR_EVENT_COMPLETED')?.payload).toEqual({ eventId: 'gate_rattle', cancelled: false });
    expect(h.agent.getSnapshot()).toMatchObject({ current: null, visuals: [] });
  });
  it('the crawl runs in order: latch, gate bursts open, crawl, leap with scream, blackout', () => {
    const h = setup();
    h.startRun();
    h.select('the_crawl');
    expect(h.audio.lastAmbient).toBe(0);                           // silence first
    expect(h.agent.getSnapshot().scene.dark).toBe(0.85);
    h.advance(700);  expect(h.audio.played.map((p) => p.sound)).toContain('latch');
    h.advance(450);  expect(h.agent.getSnapshot().scene.gate).toBe('open');
    h.advance(250);  expect(h.agent.getSnapshot().visuals.map((v) => v.effect)).toContain('crawl');
    h.advance(1100); expect(h.agent.getSnapshot().visuals.map((v) => v.effect)).toContain('leap');
    expect(h.audio.played.map((p) => p.sound)).toContain('scream');
    h.advance(1400); expect(h.agent.getSnapshot().visuals.map((v) => v.effect)).toContain('blackout');
    h.advance(1610); expect(h.agent.getSnapshot()).toMatchObject({ current: null, scene: { gate: 'open', dark: 0.45 } });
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
    h.select('silence');
    expect(h.audio.lastAmbient).toBe(0);
    h.advance(4010);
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

describe('Horror Agent: the persistent scene (gate and darkness)', () => {
  const scenes = (h: ReturnType<typeof setup>) => h.events.filter((e) => e.name === 'SCENE_CHANGED').map((e) => e.payload);
  it('the creak leaves the gate ajar, and it STAYS ajar', () => {
    const h = setup();
    h.startRun();
    h.select('gate_creak'); h.advance(200);
    expect(h.agent.getSnapshot().scene.gate).toBe('ajar');
    h.advance(30_000);
    expect(h.agent.getSnapshot().scene.gate).toBe('ajar');
    expect(scenes(h)).toEqual([{ gate: 'ajar', dark: 0 }]);
  });
  it('the darkness persists after the event that caused it', () => {
    const h = setup();
    h.startRun();
    h.select('darken'); h.advance(20_000);
    expect(h.agent.getSnapshot().scene.dark).toBe(0.55);
  });
  it('the gate never closes again: an open gate does not go back to ajar', () => {
    const h = setup();
    h.startRun();
    h.select('the_crawl'); h.advance(5500);
    h.select('gate_creak'); h.advance(4000);
    expect(h.agent.getSnapshot().scene.gate).toBe('open');
  });
  it('ending the run mid-crawl: stops the sounds, cancels what is pending, resets the scene', () => {
    const h = setup();
    h.startRun();
    h.select('the_crawl');
    h.advance(1500);                     // gate open, crawl started, leap and scream still pending
    h.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    expect(h.audio.stopped).toEqual(expect.arrayContaining(['growl', 'scuttle']));
    h.advance(6000);
    expect(h.audio.played.map((p) => p.sound)).not.toContain('scream');
    expect(h.agent.getSnapshot().scene).toEqual({ gate: 'closed', dark: 0 });
    expect(scenes(h).at(-1)).toEqual({ gate: 'closed', dark: 0 });
    expect(h.sched.pending()).toBe(0);
  });
  it('each run starts with the gate closed and the light normal', () => {
    const h = setup();
    h.startRun();
    h.select('gate_creak'); h.advance(4000);
    h.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    h.startRun();
    expect(h.agent.getSnapshot().scene).toEqual({ gate: 'closed', dark: 0 });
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
    h.select('shadow_pass');           // cooldown 12 s
    h.advance(5000);
    h.select('shadow_pass');
    expect(h.agent.getSnapshot().log.at(-1)?.outcome).toBe('rejected');
    h.advance(7100);
    h.select('shadow_pass');
    expect(h.agent.getSnapshot().current?.eventId).toBe('shadow_pass');
  });
  it('ignores selections outside a run', () => {
    const h = setup();
    h.select('the_crawl');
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
    h.select('wind');
    expect(h.agent.getSnapshot().current).toBeNull();
    h.bus.emit('FACE_DETECTED', { confidence: 1 });
    expect(h.audio.lastAmbient).toBeGreaterThan(0);
    h.select('wind');
    expect(h.agent.getSnapshot().current?.eventId).toBe('wind');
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
    h.select('face_flash'); h.advance(500);   // flash at 400 ms
    h.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    h.startRun();
    h.select('flicker'); h.advance(700);      // flash at 600 ms of this event, 800 ms after the last one
    expect(h.agent.getSnapshot().flashes.softened).toBe(1);
  });
  it('reduced effects: the crawl has no flashes, no impact and a quieter scream; the leap is soft', () => {
    const full = setup();
    full.startRun(); full.select('the_crawl'); full.advance(2600);
    const soft = setup({ reduced: true });
    soft.startRun(); soft.select('the_crawl'); soft.advance(2600);
    expect(soft.agent.getSnapshot().flashes.shown).toBe(0);
    expect(soft.audio.played.map((p) => p.sound)).not.toContain('impact');
    const scream = (x: typeof full) => x.audio.played.find((p) => p.sound === 'scream')!.gain;
    expect(scream(soft)).toBeLessThan(scream(full));
    expect(soft.agent.getSnapshot().visuals.find((v) => v.effect === 'leap')?.variant).toBe('soft');
  });
});

describe('Horror Agent: operator preview', () => {
  it('plays an event outside a run without telling the bus, then restores the scene', () => {
    const h = setup();
    expect(h.agent.preview('gate_creak')).toBe(true);
    h.advance(300);
    expect(h.agent.getSnapshot().scene.gate).toBe('ajar');
    h.advance(4000 + 2600);
    expect(h.names().filter((n) => n.startsWith('HORROR') || n === 'SCENE_CHANGED')).toEqual([]);
    expect(h.agent.getSnapshot().log.at(-1)?.outcome).toBe('preview');
    expect(h.agent.getSnapshot().scene.gate).toBe('closed');
  });
  it('is refused during a run', () => {
    const h = setup();
    h.startRun();
    expect(h.agent.preview('eyes')).toBe(false);
  });
});

describe('Audio engine', () => {
  it('falls back to silence when the browser has no Web Audio (jsdom)', () => {
    const a = createAudio();
    expect(a).toBeInstanceOf(NullAudio);
    expect(() => a.play('scream', 1, 100)()).not.toThrow();
  });
});
