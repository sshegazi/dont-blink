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
  it('the glass room has no sudden brightness jumps at all (no flash cues)', () => {
    for (const f of EVENT_FRAMES) {
      const sc = HORROR_SCRIPTS[f.id]!;
      expect([...sc.cues, ...(sc.reduced ?? [])].some((c) => c.kind === 'visual' && c.flash), f.id).toBe(false);
    }
  });
  it('the reduced close contact has no impact sound and no jolt', () => {
    const r = HORROR_SCRIPTS.close_contact!.reduced!;
    expect(r.some((c) => c.kind === 'audio' && c.sound === 'glass_contact')).toBe(false);
    expect(r.some((c) => c.kind === 'visual')).toBe(false);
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
    h.select('latch');
    expect(h.names()).toContain('HORROR_EVENT_STARTED');
    expect(h.audio.played.map((p) => p.sound)).toEqual(['latch']);
    h.advance(1990);
    expect(h.names()).not.toContain('HORROR_EVENT_COMPLETED');
    h.advance(20);
    expect(h.events.find((e) => e.name === 'HORROR_EVENT_COMPLETED')?.payload).toEqual({ eventId: 'latch', cancelled: false });
    expect(h.agent.getSnapshot().current).toBeNull();
    expect(h.agent.getSnapshot().log.at(-1)?.outcome).toBe('played');
  });
  it('fires delayed cues at their offset (close contact: impact at 400 ms, breath at 840 ms)', () => {
    const h = setup();
    h.startRun();
    h.select('close_contact');
    expect(h.audio.played).toEqual([]);
    expect(h.audio.lastAmbient).toBe(0.15); // the room tone drops out first
    h.advance(400);
    expect(h.audio.played.map((p) => p.sound)).toEqual(['glass_contact']);
    expect(h.agent.getSnapshot().scene.pane).toBe('contact');
    h.advance(440);
    expect(h.audio.played.map((p) => p.sound)).toEqual(['glass_contact', 'breath']);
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
  it('restores the room tone after an ambient-changing event', () => {
    const h = setup();
    h.startRun();
    const before = h.audio.lastAmbient;
    h.select('silence');
    expect(h.audio.lastAmbient).toBe(0);
    h.advance(4010);
    expect(h.audio.lastAmbient).toBe(before);
  });
  it('raises the room tone with the threat level', () => {
    const h = setup();
    h.startRun();
    const calm = h.audio.lastAmbient!;
    h.bus.emit('THREAT_LEVEL_CHANGED', { from: 'CALM', to: 'CRITICAL', survivalMs: 75_000 });
    expect(h.audio.lastAmbient!).toBeGreaterThan(calm);
  });
});

describe('Horror Agent: the persistent glass room', () => {
  const scenes = (h: ReturnType<typeof setup>) => h.events.filter((e) => e.name === 'SCENE_CHANGED').map((e) => e.payload);
  it('a sighting puts the Hollow in the pane, and it STAYS after the event ends', () => {
    const h = setup();
    h.startRun();
    h.select('sighting_silent');
    expect(h.agent.getSnapshot().scene.pane).toBe('listening');
    h.advance(20_000);
    expect(h.agent.getSnapshot().scene.pane).toBe('listening');
    expect(scenes(h)).toEqual([{ pane: 'listening', lamp: 'normal', mist: 0 }]);
  });
  it('the breath leaves mist on the glass', () => {
    const h = setup();
    h.startRun();
    h.select('sighting_breath');
    h.advance(1300);
    expect(h.agent.getSnapshot().scene).toEqual({ pane: 'listening', lamp: 'normal', mist: 1 });
  });
  it('the latch toggles the far lamp, and the lamp state is remembered', () => {
    const h = setup();
    h.startRun();
    h.select('latch'); h.advance(2000);
    expect(h.agent.getSnapshot().scene.lamp).toBe('dipped');
    h.advance(20_000);
    expect(h.agent.getSnapshot().scene.lamp).toBe('dipped');
    h.select('latch'); h.advance(2000);
    expect(h.agent.getSnapshot().scene.lamp).toBe('normal');
  });
  it('no snapping back: after contact, the pane never returns to the listening pose', () => {
    const h = setup();
    h.startRun();
    h.select('close_contact'); h.advance(4000);
    h.select('sighting_silent');
    expect(h.agent.getSnapshot().scene.pane).toBe('contact');
  });
  it('ending the run during a cue: stops its sound, cancels pending cues, clears the room', () => {
    const h = setup();
    h.startRun();
    h.select('close_contact');
    h.advance(500);                      // impact played, breath still pending
    h.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    expect(h.audio.stopped).toContain('glass_contact');
    h.advance(5000);
    expect(h.audio.played.map((p) => p.sound)).not.toContain('breath');
    expect(h.agent.getSnapshot().scene).toEqual({ pane: 'empty', lamp: 'normal', mist: 0 });
    expect(scenes(h).at(-1)).toEqual({ pane: 'empty', lamp: 'normal', mist: 0 });
    expect(h.sched.pending()).toBe(0);
  });
  it('each run starts with an empty room', () => {
    const h = setup();
    h.startRun();
    h.select('sighting_silent'); h.advance(3000);
    h.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    h.startRun();
    expect(h.agent.getSnapshot().scene.pane).toBe('empty');
  });
});

describe('Horror Agent: safety rules', () => {
  it('rejects a second event while one is playing (one foreground encounter at a time)', () => {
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
    h.select('caster');                // cooldown 14 s
    h.advance(5000);
    h.select('caster');
    expect(h.agent.getSnapshot().log.at(-1)?.outcome).toBe('rejected');
    h.advance(9100);
    h.select('caster');
    expect(h.agent.getSnapshot().current?.eventId).toBe('caster');
  });
  it('ignores selections outside a run', () => {
    const h = setup();
    h.select('close_contact');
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
    h.select('caster');
    expect(h.agent.getSnapshot().current).toBeNull();
    h.bus.emit('FACE_DETECTED', { confidence: 1 });
    expect(h.audio.lastAmbient).toBeGreaterThan(0);
    h.select('caster');
    expect(h.agent.getSnapshot().current?.eventId).toBe('caster');
  });
  it('a blink plays the elimination sound and leaves nothing running', () => {
    const h = setup();
    h.startRun();
    h.select('distorted_voice');
    h.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    expect(h.audio.stopped).toContain('voice');
    expect(h.agent.getSnapshot()).toMatchObject({ active: false, current: null, visuals: [] });
    expect(h.audio.played.at(-1)?.sound).toBe('flatline');
    expect(h.audio.lastAmbient).toBe(0);
  });
  it('reduced effects: close contact becomes the listening pose with a softer breath, no impact, no jolt', () => {
    const full = setup();
    full.startRun(); full.select('close_contact'); full.advance(1000);
    const soft = setup({ reduced: true });
    soft.startRun(); soft.select('close_contact'); soft.advance(1000);
    expect(soft.agent.getSnapshot().scene.pane).toBe('listening');
    expect(soft.audio.played.map((p) => p.sound)).toEqual(['breath']);
    expect(soft.audio.played[0]!.gain).toBeLessThan(full.audio.played.find((p) => p.sound === 'breath')!.gain);
    expect(soft.agent.getSnapshot().visuals).toEqual([]);
  });
});

describe('Horror Agent: operator preview', () => {
  it('plays an event outside a run without telling the bus, then restores the room', () => {
    const h = setup();
    expect(h.agent.preview('sighting_breath')).toBe(true);
    h.advance(1400);
    expect(h.agent.getSnapshot().scene).toMatchObject({ pane: 'listening', mist: 1 });
    h.advance(4500 + 2600);
    expect(h.names().filter((n) => n.startsWith('HORROR') || n === 'SCENE_CHANGED')).toEqual([]);
    expect(h.agent.getSnapshot().log.at(-1)?.outcome).toBe('preview');
    expect(h.agent.getSnapshot().scene.pane).toBe('empty');
  });
  it('is refused during a run', () => {
    const h = setup();
    h.startRun();
    expect(h.agent.preview('sighting_silent')).toBe(false);
  });
});

describe('Audio engine', () => {
  it('falls back to silence when the browser has no Web Audio (jsdom)', () => {
    const a = createAudio();
    expect(a).toBeInstanceOf(NullAudio);
    expect(() => a.play('glass_contact', 1, 100)()).not.toThrow();
  });
});
