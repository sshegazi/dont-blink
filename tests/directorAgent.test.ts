import { describe, it, expect } from 'vitest';
import { EventBus } from '../src/core/eventBus';
import { FakeClock } from '../src/core/clock';
import { DEFAULT_PARAMS } from '../src/ai/search/directorModel';
import { DirectorAgent, type KnowledgeInputs } from '../src/agents/director/directorAgent';
import { KnowledgeAgent } from '../src/agents/knowledge/knowledgeAgent';
import { HorrorAgent } from '../src/agents/horror/horrorAgent';
import { ManualScheduler } from '../src/agents/horror/scheduler';
import { NullAudio } from '../src/agents/horror/audio';
import { Coordinator } from '../src/orchestrator/coordinator';
import { EVENT_FRAMES } from '../src/ai/kb/eventFrames';
import { WAIT } from '../src/ai/search/directorModel';

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function rig(k: KnowledgeInputs = { threatRank: 0, available: ['footsteps', 'whisper', 'silence'], executedAgoMs: {} }) {
  const clock = new FakeClock();
  const bus = new EventBus(() => 0);
  let survival = 0;
  const director = new DirectorAgent(bus, () => survival, () => k, seeded(1), clock);
  const decisions: { id: number; choice: string }[] = [];
  const selected: string[] = [];
  const proposals: { decisionId: number; eventId: string }[] = [];
  bus.on('DIRECTOR_DECISION', (d) => decisions.push(d));
  bus.on('HORROR_EVENT_PROPOSED', (e) => { selected.push(e.eventId); proposals.push(e); });
  const advance = (ms: number) => { survival += ms; clock.advance(ms); director.tick(); };
  const start = () => { bus.emit('PHASE_CHANGED', { from: 'COUNTDOWN', to: 'ACTIVE' }); };
  return { bus, director, decisions, selected, proposals, advance, start, clock, setK: (n: KnowledgeInputs) => { k = n; }, now: () => survival };
}

describe('Director timing', () => {
  it('does nothing outside the ACTIVE phase', () => {
    const r = rig();
    r.advance(10_000);
    expect(r.decisions).toHaveLength(0);
    expect(r.director.getSnapshot().active).toBe(false);
  });
  it('first decision at 2 s of survival, then one every 3 s', () => {
    const r = rig(); r.start();
    r.advance(1_900); expect(r.decisions).toHaveLength(0);
    r.advance(100); expect(r.decisions).toHaveLength(1);
    r.advance(2_900); expect(r.decisions).toHaveLength(1);
    r.advance(100); expect(r.decisions).toHaveLength(2);
    expect(r.decisions.map((d) => d.id)).toEqual([1, 2]);
  });
  it('freezes when survival time stops (tracking lost pauses the clock)', () => {
    const r = rig(); r.start();
    r.advance(3_000);
    const n = r.decisions.length;
    for (let i = 0; i < 40; i++) r.director.tick(); // the stopwatch is paused: survival does not move
    expect(r.decisions).toHaveLength(n);
  });
  it('stops deciding once the run ends and starts fresh on the next one', () => {
    const r = rig(); r.start(); r.advance(3_000);
    r.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    r.advance(10_000);
    expect(r.decisions).toHaveLength(1);
    r.start();
    expect(r.director.getSnapshot().decisions).toHaveLength(0);
  });
});

describe('Director choices', () => {
  it('only selects what the Knowledge Base made available (or WAIT)', () => {
    const r = rig(); r.start();
    for (let i = 0; i < 60; i++) r.advance(4_000);
    expect(r.decisions.length).toBeGreaterThan(50);
    for (const d of r.decisions) expect(['footsteps', 'whisper', 'silence', WAIT]).toContain(d.choice);
  });
  it('proposes nothing for WAIT', () => {
    const r = rig({ threatRank: 0, available: [], executedAgoMs: {} }); r.start();
    r.advance(3_000);
    expect(r.decisions[0]!.choice).toBe(WAIT);
    expect(r.selected).toHaveLength(0);
  });
  it('PROPOSES events (it never selects directly), tagged with its decision id', () => {
    const r = rig(); r.start();
    for (let i = 0; i < 6; i++) r.advance(4_000);
    const chosen = r.decisions.filter((d) => d.choice !== WAIT);
    expect(chosen.length).toBeGreaterThan(0);
    expect(r.proposals).toEqual(chosen.map((d) => ({ decisionId: d.id, eventId: d.choice, reason: expect.any(String) })));
    const direct: string[] = [];
    r.bus.on('HORROR_EVENT_SELECTED', (e) => direct.push(e.eventId));
    for (let i = 0; i < 6; i++) r.advance(4_000);
    expect(direct).toEqual([]);
  });
  it('a vetoed proposal is marked and counted as no pressure in the belief update', () => {
    const play = (veto: boolean) => {
      const r = rig(); r.start();
      if (veto) r.bus.on('HORROR_EVENT_PROPOSED', (p) => r.bus.emit('HORROR_EVENT_VETOED', { decisionId: p.decisionId, eventId: p.eventId, policy: 'TEST', detail: '' }));
      for (let i = 0; i < 8; i++) r.advance(4_000);
      return r.director.getSnapshot();
    };
    const vetoed = play(true), normal = play(false);
    expect(vetoed.decisions.filter((d) => d.plan.choice !== WAIT).every((d) => d.vetoed)).toBe(true);
    expect(normal.decisions.some((d) => d.vetoed)).toBe(false);
    expect(vetoed.belief).not.toEqual(normal.belief);
  });
  it('is deterministic for a given random seed', () => {
    const run = () => { const r = rig(); r.start(); for (let i = 0; i < 12; i++) r.advance(4_000); return r.decisions.map((d) => d.choice).join(','); };
    expect(run()).toBe(run());
  });
  it('publishes the full explanation of the latest decision', () => {
    const r = rig(); r.start(); r.advance(3_000);
    const rec = r.director.getSnapshot().latest!;
    expect(rec.plan.explanation).toMatch(/Chosen:/);
    expect(rec.plan.tree).not.toBeNull();
    expect(rec.belief.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
  });
});

describe('Director observations feed the belief', () => {
  const nearBlinkFrames = (r: ReturnType<typeof rig>, frames: number) => {
    for (let i = 0; i < frames; i++) { r.bus.emit('EYES_OPEN', { left: 0.4, right: 0.4, confidence: 1 }); r.clock.advance(33); }
  };
  it('a burst of consecutive near-blink frames is ONE episode (TWITCH), not many', () => {
    const r = rig(); r.start(); r.advance(3_000);
    nearBlinkFrames(r, 30);
    r.advance(4_000);
    expect(r.director.getSnapshot().latest!.observation).toBe('TWITCH');
  });
  it('separate episodes count separately (FLUTTER) and move belief toward strain', () => {
    const r = rig(); r.start(); r.advance(3_000);
    const before = r.director.getSnapshot().belief;
    nearBlinkFrames(r, 3); r.clock.advance(500); nearBlinkFrames(r, 3); r.clock.advance(500); nearBlinkFrames(r, 3);
    r.advance(4_000);
    const snap = r.director.getSnapshot();
    expect(snap.latest!.observation).toBe('FLUTTER');
    expect(snap.belief[0]).toBeLessThan(before[0]);
  });
  it('a quiet round is CALM', () => {
    const r = rig(); r.start(); r.advance(3_000); r.advance(4_000);
    expect(r.director.getSnapshot().latest!.observation).toBe('CALM');
  });
  it('open eyes well below the threshold are not signs', () => {
    const r = rig(); r.start(); r.advance(3_000);
    for (let i = 0; i < 30; i++) { r.bus.emit('EYES_OPEN', { left: 0.1, right: 0.1, confidence: 1 }); r.clock.advance(33); }
    r.advance(4_000);
    expect(r.director.getSnapshot().latest!.observation).toBe('CALM');
  });
});

describe('Director + Knowledge + Coordinator + Horror together (real inference, fake time)', () => {
  function world(seed: number) {
    const clock = new FakeClock();
    const bus = new EventBus(() => 0);
    let survival = 0;
    const knowledge = new KnowledgeAgent(bus, () => survival, 'WELCOME', clock);
    const director = new DirectorAgent(bus, () => survival, () => knowledge.directorInputs(), seeded(seed), clock);
    const sched = new ManualScheduler();
    const coordinator = new Coordinator(bus, () => survival);
    const horror = new HorrorAgent(bus, { survivalMs: () => survival, audio: new NullAudio(), scheduler: sched, clock });
    const started: { id: string; at: number; rank: number }[] = [];
    bus.on('HORROR_EVENT_STARTED', (e) => started.push({ id: e.eventId, at: survival, rank: knowledge.directorInputs().threatRank }));
    bus.emit('PHASE_CHANGED', { from: 'COUNTDOWN', to: 'ACTIVE' });
    const step = () => { survival += 250; clock.advance(250); sched.advance(250); knowledge.tick(); director.tick(); };
    return { started, step, director, knowledge, horror, coordinator, bus, now: () => survival };
  }

  it('over 3 minutes of play, no event starts during its cooldown or while another runs, and none above the threat level', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const w = world(seed);
      const running: { until: number }[] = [];
      for (let t = 0; t < 180_000; t += 250) w.step();
      expect(w.started.length).toBeGreaterThan(15);
      const last = new Map<string, number>();
      let prevEnd = -1;
      for (const s of w.started) {
        const f = EVENT_FRAMES.find((x) => x.id === s.id)!;
        expect(f.minThreat).toBeLessThanOrEqual(s.rank);
        const prev = last.get(s.id);
        if (prev !== undefined) expect(s.at - prev).toBeGreaterThanOrEqual(f.cooldownMs - 500); // tick granularity
        expect(s.at).toBeGreaterThanOrEqual(prevEnd - 500);
        last.set(s.id, s.at);
        prevEnd = s.at + f.durationMs;
      }
      void running;
    }
  }, 30_000); // simulates minutes of play: slower laptops need more than the default 5 s
  it('the Horror Agent never has to reject a Director choice (KB rules and executor agree)', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const w = world(seed);
      const rejected = new Map<number, string>();
      w.horror.subscribe(() => {
        const e = w.horror.getSnapshot().log.at(-1);
        if (e?.outcome === 'rejected') rejected.set(e.id, `${e.name}: ${e.detail}`);
      });
      for (let t = 0; t < 180_000; t += 250) w.step();
      expect(w.started.length).toBeGreaterThan(15);
      expect([...rejected.values()], `seed ${seed}`).toEqual([]);
    }
  }, 30_000); // simulates minutes of play: slower laptops need more than the default 5 s
  it('pressure escalates over the run: event strength plus how close the Watcher stands', () => {
    // Escalation comes partly from what STAYS (a Watcher in the corridor presses every round), so late
    // events can be lighter while total pressure is higher.
    const presence = (w: number) => DEFAULT_PARAMS.presence[Math.min(w, DEFAULT_PARAMS.presence.length - 1)] ?? 0;
    for (const seed of [11, 12, 13]) {
      const w = world(seed);
      const perRound: { at: number; p: number }[] = [];
      let roundStrain = 0;
      w.bus.on('HORROR_EVENT_STARTED', (e) => { roundStrain += EVENT_FRAMES.find((f) => f.id === e.eventId)!.baseStrain; });
      for (let t = 0; t < 240_000; t += 250) {
        w.step();
        if (w.now() % 4000 === 0) { perRound.push({ at: w.now(), p: roundStrain + presence(w.horror.getSnapshot().scene.watcher) }); roundStrain = 0; }
      }
      const mean = (xs: number[]) => xs.reduce((x, y) => x + y, 0) / xs.length;
      const early = mean(perRound.filter((r) => r.at <= 30_000).map((r) => r.p));
      const late = mean(perRound.filter((r) => r.at > 150_000).map((r) => r.p));
      expect(late, `seed ${seed}`).toBeGreaterThan(early);
    }
  }, 30_000); // simulates minutes of play: slower laptops need more than the default 5 s
  it('a blink ends the run: the Director stops and nothing new starts', () => {
    const w = world(3);
    for (let t = 0; t < 30_000; t += 250) w.step();
    const n = w.started.length;
    w.bus.emit('PHASE_CHANGED', { from: 'ACTIVE', to: 'ELIMINATED' });
    for (let t = 0; t < 30_000; t += 250) w.step();
    expect(w.started.length).toBe(n);
  });
});
