import { describe, it, expect } from 'vitest';
import { EventBus } from '../src/core/eventBus';
import { FakeClock } from '../src/core/clock';
import { HorrorAgent } from '../src/agents/horror/horrorAgent';
import { ManualScheduler } from '../src/agents/horror/scheduler';
import { FlashLimiter } from '../src/agents/horror/flashLimiter';
import { HORROR_SCRIPTS, cueEnd } from '../src/agents/horror/horrorLibrary';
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
  it('every cue starts and ends inside its event duration', () => {
    for (const f of EVENT_FRAMES) {
      for (const c of HORROR_SCRIPTS[f.id]!) {
        expect(c.atMs, `${f.id} start`).toBeGreaterThanOrEqual(0);
        expect(cueEnd(c), `${f.id} end`).toBeLessThanOrEqual(f.durationMs);
      }
    }
  });
  it('only intensity 2 and 3 events contain flashes', () => {
    for (const f of EVENT_FRAMES) {
      const flashes = HORROR_SCRIPTS[f.id]!.filter((c) => c.kind === 'visual' && c.flash).length;
      if (f.intensity === 1) expect(flashes, f.id).toBe(0);
    }
  });
  it('no single script flashes more than the limit in any 1 s window', () => {
    for (const f of EVENT_FRAMES) {
      const times = HORROR_SCRIPTS[f.id]!.filter((c) => c.kind === 'visual' && c.flash).map((c) => c.atMs);
      for (const t of times) expect(times.filter((u) => u >= t && u < t + 1000).length, f.id).toBeLessThanOrEqual(3);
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
    h.select('tv_static');
    expect(h.names()).toContain('HORROR_EVENT_STARTED');
    expect(h.agent.getSnapshot().visuals.map((v) => v.effect)).toEqual(['static']);
    expect(h.audio.played.map((p) => p.sound)).toEqual(['static']);
    h.advance(1990);
    expect(h.names()).not.toContain('HORROR_EVENT_COMPLETED');
    h.advance(20);
    const done = h.events.find((e) => e.name === 'HORROR_EVENT_COMPLETED');
    expect(done?.payload).toEqual({ eventId: 'tv_static', cancelled: false });
    expect(h.agent.getSnapshot()).toMatchObject({ current: null, visuals: [] });
    expect(h.agent.getSnapshot().log.at(-1)?.outcome).toBe('played');
  });
  it('fires delayed cues at their offset (jumpscare face at 300 ms)', () => {
    const h = setup();
    h.startRun();
    h.select('jumpscare');
    expect(h.agent.getSnapshot().visuals).toEqual([]);
    expect(h.audio.lastAmbient).toBe(0); // the room goes silent first
    h.advance(300);
    expect(h.agent.getSnapshot().visuals.map((v) => v.effect)).toEqual(['scare']);
    expect(h.audio.played.map((p) => p.sound)).toEqual(['stinger']);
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
  it('restores the ambient level after an ambient-changing event', () => {
    const h = setup();
    h.startRun();
    const before = h.audio.lastAmbient;
    h.select('silence');
    expect(h.audio.lastAmbient).toBe(0);
    h.advance(4010);
    expect(h.audio.lastAmbient).toBe(before);
  });
  it('raises the background drone with the threat level', () => {
    const h = setup();
    h.startRun();
    const calm = h.audio.lastAmbient!;
    h.bus.emit('THREAT_LEVEL_CHANGED', { from: 'CALM', to: 'CRITICAL', survivalMs: 75_000 });
    expect(h.audio.lastAmbient!).toBeGreaterThan(calm);
  });
});

describe('Horror Agent: safety rules', () => {
  it('rejects a second event while one is playing (one at a time)', () => {
    const h = setup();
    h.startRun();
    h.select('atmosphere_shift');
    h.select('whisper');
    expect(h.events.filter((e) => e.name === 'HORROR_EVENT_STARTED')).toHaveLength(1);
    expect(h.agent.getSnapshot().log.at(-1)).toMatchObject({ eventId: 'whisper', outcome: 'rejected' });
  });
  it('rejects an event that is still cooling down', () => {
    const h = setup();
    h.startRun();
    h.select('eye_corner');            // cooldown 11 s
    h.advance(3000);
    h.select('eye_corner');
    expect(h.agent.getSnapshot().log.at(-1)?.outcome).toBe('rejected');
    h.advance(8100);
    h.select('eye_corner');
    expect(h.agent.getSnapshot().current?.eventId).toBe('eye_corner');
  });
  it('ignores selections outside a run', () => {
    const h = setup();
    h.select('jumpscare');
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
    h.select('shadow');
    expect(h.agent.getSnapshot().current).toBeNull();
    h.bus.emit('FACE_DETECTED', { confidence: 1 });
    expect(h.audio.lastAmbient).toBeGreaterThan(0);
    h.select('shadow');
    expect(h.agent.getSnapshot().current?.eventId).toBe('shadow');
  });
  it('a blink (leaving the run) cancels everything at once and plays the elimination sound', () => {
    const h = setup();
    h.startRun();
    h.select('distorted_voice');
    h.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    expect(h.audio.stopped).toContain('voice');
    expect(h.agent.getSnapshot()).toMatchObject({ active: false, current: null, visuals: [] });
    expect(h.audio.played.at(-1)?.sound).toBe('flatline');
    expect(h.audio.lastAmbient).toBe(0);
    h.advance(5000);
    expect(h.sched.pending()).toBe(0); // no leftover timers firing into the next screen
  });
  it('the flash limit is global, not per event: flashes from the previous event still count', () => {
    const h = setup({ maxFlashes: 2 });
    h.startRun();
    h.select('red_warning');          // flashes at 0 and 800 ms: both allowed (2 per second)
    h.advance(900);
    h.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    h.startRun();                     // a new run straight away (new cooldowns, same eyes)
    h.select('red_warning');          // a flash at 900 ms would be the 3rd inside one second
    expect(h.agent.getSnapshot().visuals[0]).toMatchObject({ variant: 'soft', flash: false });
  });
  it('denied flashes become soft variants instead of being skipped', () => {
    const h = setup({ maxFlashes: 1 });
    h.startRun();
    h.select('red_warning'); // pulses at 0 and 800 ms: the second one is inside the 1 s window
    h.advance(810);
    const vis = h.agent.getSnapshot().visuals;
    expect(vis.map((v) => [v.variant, v.flash])).toEqual([['full', true], ['soft', false]]);
    expect(h.agent.getSnapshot().flashes).toEqual({ shown: 1, softened: 1 });
  });
  it('reduced effects: no flashes at all, soft visuals, quieter jumpscare', () => {
    const full = setup();
    full.startRun(); full.select('jumpscare'); full.advance(300);
    const soft = setup({ reduced: true });
    soft.startRun(); soft.select('jumpscare'); soft.advance(300);
    expect(soft.agent.getSnapshot().visuals[0]).toMatchObject({ effect: 'scare', variant: 'soft', flash: false });
    expect(soft.agent.getSnapshot().flashes.shown).toBe(0);
    expect(soft.audio.played[0]!.gain).toBeLessThan(full.audio.played[0]!.gain);
  });
});

describe('Horror Agent: operator preview', () => {
  it('plays an event outside a run without telling the bus (KB and Director never see it)', () => {
    const h = setup();
    expect(h.agent.preview('creepy_face')).toBe(true);
    expect(h.agent.getSnapshot().visuals.map((v) => v.effect)).toEqual(['face']);
    h.advance(1300);
    expect(h.names().filter((n) => n.startsWith('HORROR'))).toEqual([]);
    expect(h.agent.getSnapshot().log.at(-1)?.outcome).toBe('preview');
  });
  it('is refused during a run', () => {
    const h = setup();
    h.startRun();
    expect(h.agent.preview('creepy_face')).toBe(false);
  });
});

describe('Audio engine', () => {
  it('falls back to silence when the browser has no Web Audio (jsdom)', () => {
    const a = createAudio();
    expect(a).toBeInstanceOf(NullAudio);
    expect(() => a.play('stinger', 1, 100)()).not.toThrow();
  });
});
