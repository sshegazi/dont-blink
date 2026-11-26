import { describe, it, expect } from 'vitest';
import { EventBus } from '../src/core/eventBus';
import { FakeClock } from '../src/core/clock';
import { seededRng } from '../src/core/random';
import { HorrorAgent } from '../src/agents/horror/horrorAgent';
import { ManualScheduler } from '../src/agents/horror/scheduler';
import { AMBIENT_POOL, THUNDER } from '../src/agents/horror/ambienceDirector';
import { RECORDED } from '../src/agents/horror/soundBank.generated';
import { isSample, SAMPLE_MS, type SoundId } from '../src/agents/horror/horrorLibrary';
import type { AudioOutput, Where } from '../src/agents/horror/audio';

class Rec implements AudioOutput {
  played: { sound: SoundId; atMs: number; durationMs: number; where?: Where }[] = [];
  stopped: SoundId[] = [];
  tension: number[] = [];
  now = 0;
  play(sound: SoundId, _gain: number, durationMs: number, where?: Where) {
    this.played.push({ sound, atMs: this.now, durationMs, where });
    return () => { this.stopped.push(sound); };
  }
  setAmbient() {}
  setTension(k: number) { this.tension.push(k); }
  silence() {}
  setMaster() {}
  unlock() {}
  status = 'ready' as const;
  preload() { return Promise.resolve(); }
}

function setup(seed = 7) {
  const sched = new ManualScheduler();
  const clock = new FakeClock();
  const bus = new EventBus(() => clock.now());
  const audio = new Rec();
  let survival = 0;
  const agent = new HorrorAgent(bus, {
    survivalMs: () => survival, audio, scheduler: sched, clock, random: seededRng(seed),
    settings: { intensityScale: 1, maxFlashesPerSecond: 3 },
  });
  const advance = (ms: number) => {
    for (let left = ms; left > 0; left -= 50) { const s = Math.min(50, left); clock.advance(s); survival += s; audio.now = survival; sched.advance(s); }
  };
  const startRun = () => bus.emit('PHASE_CHANGED', { from: 'COUNTDOWN', to: 'ACTIVE' });
  return { agent, bus, audio, sched, advance, startRun };
}

const incidental = new Set<string>([...AMBIENT_POOL, ...THUNDER].map((a) => a.sound));

describe('Ambience layer: random environmental sound between encounters', () => {
  it('every clip it uses exists in the recorded bank (or is synthesized), and is never asked to play longer than it is', () => {
    for (const a of [...AMBIENT_POOL, ...THUNDER]) {
      if (isSample(a.sound)) {
        expect(a.sound in RECORDED, a.id).toBe(true);
        expect(a.durationMs, a.id).toBeLessThanOrEqual(SAMPLE_MS[a.sound]);
      }
    }
  });
  it('plays a varied stream of sounds during a run, never the same one twice in a row, all placed in 3D', () => {
    const h = setup();
    h.startRun();
    h.advance(120_000);
    const s = h.audio.played.filter((p) => incidental.has(p.sound));
    expect(s.length).toBeGreaterThan(10);
    expect(new Set(s.map((p) => p.sound)).size).toBeGreaterThan(5);
    for (let i = 1; i < s.length; i++) if (!s[i]!.sound.startsWith('thunder')) expect(s[i]!.sound).not.toBe(s[i - 1]!.sound);
    expect(s.every((p) => p.where)).toBe(true);
    // something comes from behind the player at least once
    expect(s.some((p) => p.where!.from.z > 0.5)).toBe(true);
  });
  it('thunder rolls in now and then (every 35-75 s), not constantly', () => {
    const h = setup(3);
    h.startRun();
    h.advance(180_000);
    const t = h.audio.played.filter((p) => p.sound.startsWith('thunder'));
    expect(t.length).toBeGreaterThanOrEqual(2);
    expect(t.length).toBeLessThanOrEqual(6);
    for (let i = 1; i < t.length; i++) expect(t[i]!.atMs - t[i - 1]!.atMs).toBeGreaterThanOrEqual(30_000);
  });
  it('is sparser when calm and denser at CRITICAL', () => {
    const count = (critical: boolean) => {
      const h = setup(11);
      h.startRun();
      if (critical) h.bus.emit('THREAT_LEVEL_CHANGED', { from: 'CALM', to: 'CRITICAL', survivalMs: 0 });
      h.advance(90_000);
      return h.audio.played.filter((p) => incidental.has(p.sound) && !p.sound.startsWith('thunder')).length;
    };
    expect(count(true)).toBeGreaterThan(count(false));
  });
  it('the Watcher is heard from where it stands, only while it is in the corridor', () => {
    const h = setup(5);
    h.startRun();
    h.advance(60_000);
    const creature = new Set(AMBIENT_POOL.filter((a) => a.layer === 'creature').map((a) => a.sound));
    expect(h.audio.played.filter((p) => creature.has(p.sound))).toEqual([]);
    h.bus.emit('HORROR_EVENT_SELECTED', { eventId: 'watcher_appears', reason: 'test' });
    h.advance(90_000);
    const heard = h.audio.played.filter((p) => creature.has(p.sound) && p.atMs > 64_000);
    expect(heard.length).toBeGreaterThan(0);
    for (const p of heard) expect(p.where!.from.z).toBeLessThan(-10); // down the corridor, far away
  });
  it('never plays during an encounter, and hushes what is playing when one starts', () => {
    const h = setup(9);
    h.startRun();
    h.advance(20_000);
    const before = h.audio.played.length;
    h.bus.emit('HORROR_EVENT_SELECTED', { eventId: 'face_reveal', reason: 'test' });
    const eventSounds = new Set(['breath_wet', 'inhale', 'whisper', 'sting_face', 'sting_face_b']);
    h.advance(5600);
    const during = h.audio.played.slice(before).filter((p) => !eventSounds.has(p.sound));
    expect(during).toEqual([]);
  });
  it('stops at tracking loss and at the end of the run, and leaves nothing scheduled', () => {
    const h = setup(2);
    h.startRun();
    h.advance(30_000);
    h.bus.emit('TRACKING_LOST', { reason: 'no_face' });
    const n = h.audio.played.length;
    h.advance(20_000);
    expect(h.audio.played.length).toBe(n);
    h.bus.emit('FACE_DETECTED', { confidence: 1 });
    h.advance(30_000);
    expect(h.audio.played.length).toBeGreaterThan(n);
    h.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    const m = h.audio.played.length;
    h.advance(60_000);
    expect(h.audio.played.length).toBe(m);
    expect(h.sched.pending()).toBe(0);
  });
  it('is the same sequence for the same seed (randomness is injected)', () => {
    const run = () => { const h = setup(42); h.startRun(); h.advance(60_000); return h.audio.played.map((p) => `${p.atMs}:${p.sound}`); };
    expect(run()).toEqual(run());
  });
});

describe('Tension: the heartbeat follows the danger', () => {
  it('rises with the threat tier and the Watcher coming closer, jumps on a near-blink, and is 0 outside a run', () => {
    const h = setup();
    h.startRun();
    const calm = h.agent.getSnapshot().tension;
    h.bus.emit('THREAT_LEVEL_CHANGED', { from: 'CALM', to: 'DANGER', survivalMs: 0 });
    const danger = h.agent.getSnapshot().tension;
    h.bus.emit('HORROR_EVENT_SELECTED', { eventId: 'watcher_appears', reason: 'test' });
    h.advance(4000);
    const watched = h.agent.getSnapshot().tension;
    h.bus.emit('EYES_CLOSED_CANDIDATE', { left: 0.1, right: 0.1 } as never);
    const jumped = h.agent.getSnapshot().tension;
    h.advance(8000);
    const settled = h.agent.getSnapshot().tension;
    expect(danger).toBeGreaterThan(calm);
    expect(watched).toBeGreaterThan(danger);
    expect(jumped).toBeGreaterThan(watched);
    expect(settled).toBeLessThan(jumped);
    h.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    expect(h.audio.tension.at(-1)).toBe(0);
  });
});
