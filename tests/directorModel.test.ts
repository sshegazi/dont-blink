import { describe, it, expect } from 'vitest';
import { DirectorModel, DEFAULT_PARAMS, WAIT, type RootInput, type DState } from '../src/ai/search/directorModel';
import { planDecision } from '../src/ai/search/plan';
import { EVENT_FRAMES } from '../src/ai/kb/eventFrames';

const allFor = (rank: number) => EVENT_FRAMES.filter((f) => f.minThreat <= rank).map((f) => f.id);
const input = (over: Partial<RootInput> = {}): RootInput => ({
  strain: 0.2, sensitivity: 1, threatRank: 3, availableNow: new Set(allFor(3)), executedAgoMs: {}, ...over,
});
const play = (m: DirectorModel, s: DState, move: string, resp = 'DISTRACT') => m.result(m.result(s, move), resp);

describe('Director model: legal actions', () => {
  it('the root offers exactly what the Knowledge Base says is available, plus WAIT', () => {
    const m = new DirectorModel(input({ availableNow: new Set(['shadow_pass', 'whisper']) }));
    expect(m.actions(m.initial()).sort()).toEqual(['shadow_pass', 'wait'.toUpperCase(), 'whisper'].sort());
  });
  it('a played event is cooling down in later rounds, and returns after exactly its cooldown', () => {
    // shadow_pass: 12 s cooldown, 4 s rounds. Played at t=0, so it is back at t=12 s (round 3), not before.
    const m = new DirectorModel(input(), { ...DEFAULT_PARAMS, depthRounds: 6 });
    let s = play(m, m.initial(), 'shadow_pass');
    const seen: boolean[] = [];
    for (let round = 1; round <= 3; round++) { seen.push(m.actions(s).includes('shadow_pass')); s = play(m, s, WAIT); }
    expect(seen).toEqual([false, false, true]);
  });
  it('cooldowns that already started are honoured from executedAgoMs', () => {
    const m = new DirectorModel(input({ executedAgoMs: { distorted_voice: 15_000 } })); // 20 s cooldown, 5 s left
    const s0 = m.initial();
    expect(s0.cooldown[EVENT_FRAMES.findIndex((f) => f.id === 'distorted_voice')]).toBe(2);
  });
  it('deeper rounds respect the threat gate', () => {
    const m = new DirectorModel(input({ threatRank: 0, availableNow: new Set(allFor(0)) }));
    const s = play(m, m.initial(), WAIT);
    const ids = m.actions(s);
    expect(ids).not.toContain('the_crawl');
    expect(ids).not.toContain('face_flash');
    expect(ids).toContain('shadow_pass');
  });
  it('MIN always has the three coping responses', () => {
    const m = new DirectorModel(input());
    expect(m.actions(m.result(m.initial(), 'shadow_pass'))).toEqual(['FOCUS', 'BRACE', 'DISTRACT']);
  });
});

describe('Director model: scoring', () => {
  it('overload is penalised: close contact on an already strained player scores worse than waiting', () => {
    const m = new DirectorModel(input({ strain: 0.8, sensitivity: 1.25, threatRank: 3 }));
    const scare = m.stage(m.result(m.initial(), 'the_crawl'), null);
    const wait = m.stage(m.result(m.initial(), WAIT), null);
    expect(scare.overload).toBeLessThan(0);
    expect(wait.overload).toBe(0);
  });
  it('repeating a recent event is penalised, a new category is rewarded', () => {
    const m = new DirectorModel(input({ recent: ['shadow_pass'], lastCategory: 'hybrid' }));
    const again = m.stage(m.result(m.initial(), 'shadow_pass'), 'FOCUS');
    const other = m.stage(m.result(m.initial(), 'darken'), 'FOCUS');
    expect(again.repetition).toBeLessThan(0);
    expect(other.repetition).toBe(0);
    expect(other.variety).toBeGreaterThan(again.variety);
  });
  it('coping responses dampen what they are good against', () => {
    const m = new DirectorModel(input({ strain: 0.2 }));
    const brace = m.stage(m.result(m.initial(), 'the_crawl'), 'BRACE').strain;
    const distract = m.stage(m.result(m.initial(), 'the_crawl'), 'DISTRACT').strain;
    expect(brace).toBeLessThan(distract);
    const whisperDistract = m.stage(m.result(m.initial(), 'whisper'), 'DISTRACT').strain;
    const whisperFocus = m.stage(m.result(m.initial(), 'whisper'), 'FOCUS').strain;
    expect(whisperDistract).toBeLessThan(whisperFocus + 0.02); // distract helps against audio
  });
  it('the model ends after depthRounds rounds', () => {
    const m = new DirectorModel(input(), { ...DEFAULT_PARAMS, depthRounds: 2 });
    let s = m.initial();
    for (let i = 0; i < 4; i++) { expect(m.isTerminal(s)).toBe(false); s = m.result(s, m.actions(s)[0]!); }
    expect(m.isTerminal(s)).toBe(true);
  });
});

describe('Director planning (belief + threat in, action out)', () => {
  const plan = (belief: [number, number, number], rank: number, extra = {}) =>
    planDecision({ belief, threatRank: rank, availableNow: allFor(rank), executedAgoMs: {}, rng: () => 0, epsilon: 0, verify: true, ...extra });
  const strainOf = (id: string) => EVENT_FRAMES.find((f) => f.id === id)?.baseStrain ?? 0;

  it('Alpha-Beta agrees with plain Minimax on the real model, at every threat level', () => {
    for (const rank of [0, 1, 2, 3]) {
      for (const belief of [[0.7, 0.25, 0.05], [0.2, 0.5, 0.3], [0.05, 0.25, 0.7]] as [number, number, number][]) {
        const r = plan(belief, rank, { epsilon: 0.08 });
        expect(r.stats.verified).toBe(true);
        expect(r.stats.alphaBetaNodes).toBeLessThan(r.stats.minimaxNodes!);
      }
    }
  });
  it('a frayed player is left alone while threat is low', () => {
    expect(plan([0.05, 0.25, 0.7], 0).choice).toBe(WAIT);
  });
  it('a steady player gets stronger events as the threat level rises', () => {
    const steady: [number, number, number] = [0.8, 0.18, 0.02];
    const by = [0, 1, 2, 3].map((r) => strainOf(plan(steady, r).choice));
    expect(by[3]).toBeGreaterThan(by[0]!);
    expect(by[3]).toBeGreaterThanOrEqual(by[2]!);
  });
  it('never proposes an event the Knowledge Base did not allow', () => {
    for (let i = 0; i < 40; i++) {
      const r = planDecision({ belief: [0.5, 0.3, 0.2], threatRank: 3, availableNow: ['whisper', 'silence'], executedAgoMs: {}, rng: () => i / 40, epsilon: 0.5 });
      expect(['whisper', 'silence', WAIT]).toContain(r.choice);
    }
  });
  it('epsilon sampling: a different random draw can pick a different near-optimal action, never a bad one', () => {
    const picks = new Set<string>();
    let near: string[] = [];
    for (let i = 0; i < 10; i++) {
      const r = plan([0.7, 0.25, 0.05], 1, { epsilon: 0.1, rng: () => i / 10, verify: false });
      picks.add(r.choice); near = r.nearOptimal;
    }
    expect(picks.size).toBeGreaterThan(1);
    for (const p of picks) expect(near).toContain(p);
  });
  it('epsilon 0 is deterministic', () => {
    const a = plan([0.5, 0.3, 0.2], 2, { rng: () => 0.1, verify: false });
    const b = plan([0.5, 0.3, 0.2], 2, { rng: () => 0.9, verify: false });
    expect(a.choice).toBe(b.choice);
  });
  it('returns an inspectable tree with pruned branches', () => {
    const r = plan([0.7, 0.25, 0.05], 3);
    expect(r.tree).not.toBeNull();
    const flat: any[] = [];
    const walk = (n: any) => { flat.push(n); n.children.forEach(walk); };
    walk(r.tree);
    expect(flat.some((n) => n.pruned)).toBe(true);
    expect(r.tree!.children.length).toBe(r.candidates.length);
  });
});

describe('Director model: the gate', () => {
  it('the creak leaves the gate ajar: no second creak later in the same line of play', () => {
    const m = new DirectorModel(input(), { ...DEFAULT_PARAMS, depthRounds: 6 });
    let s = play(m, m.initial(), 'gate_creak');
    expect(s.gate).toBe('ajar');
    for (let i = 0; i < 5; i++) { expect(m.actions(s)).not.toContain('gate_creak'); s = play(m, s, WAIT); }
  });
  it('the crawl opens the gate and is spent: no gate events and no second crawl afterwards', () => {
    const m = new DirectorModel(input(), { ...DEFAULT_PARAMS, depthRounds: 6 });
    let s = play(m, m.initial(), 'the_crawl');
    expect(s).toMatchObject({ gate: 'open', climaxSpent: true });
    for (let i = 0; i < 5; i++) {
      const acts = m.actions(s);
      expect(acts).not.toContain('the_crawl');
      expect(acts).not.toContain('gate_rattle');
      s = play(m, s, WAIT);
    }
  });
  it('respects what the Knowledge Base says about the gate and the climax', () => {
    const open = new DirectorModel(input({ gate: 'open', climaxSpent: true }));
    const acts = open.actions(play(open, open.initial(), WAIT));
    expect(acts.filter((a) => a.startsWith('gate') || a === 'the_crawl')).toEqual([]);
  });
  it('the room settles after the crawl: only WAIT until the settle time has passed', () => {
    const m = new DirectorModel(input(), { ...DEFAULT_PARAMS, depthRounds: 6 });
    const s = play(m, m.initial(), 'the_crawl'); // 5.5 s + 4 s settle -> 2 more rounds of quiet
    expect(m.actions(s)).toEqual([WAIT]);
    expect(m.actions(play(m, s, WAIT))).toEqual([WAIT]);
    expect(m.actions(play(m, play(m, s, WAIT), WAIT)).length).toBeGreaterThan(1);
  });
  it('an open gate keeps the pressure up while the Director waits (presence)', () => {
    const closed = new DirectorModel(input({ strain: 0.4, gate: 'closed' }));
    const open = new DirectorModel(input({ strain: 0.4, gate: 'open' }));
    const c = closed.stage(closed.result(closed.initial(), WAIT), null).strain;
    const o = open.stage(open.result(open.initial(), WAIT), null).strain;
    expect(o).toBeGreaterThan(c);
  });
  it('waiting right after an event earns the quiet reward; waiting after waiting does not', () => {
    const after = new DirectorModel(input({ recent: ['gate_rattle'] }));
    const idle = new DirectorModel(input({ recent: [WAIT] }));
    expect(after.stage(after.result(after.initial(), WAIT), null).quiet).toBe(DEFAULT_PARAMS.rewards.quiet);
    expect(idle.stage(idle.result(idle.initial(), WAIT), null).quiet).toBe(0);
  });
  it('a participant who had the crawl last attempt gets a penalty on it this run', () => {
    const m = new DirectorModel(input({ climaxPenalty: 0.6 }));
    expect(m.stage(m.result(m.initial(), 'the_crawl'), null).spent).toBe(-0.6);
    expect(m.stage(m.result(m.initial(), 'eyes'), null).spent).toBe(0);
  });
});
