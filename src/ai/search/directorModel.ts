import type { AdversarialGame, Side } from './minimax';
import { EVENT_FRAMES, type EventFrame } from '../kb/eventFrames';

/**
 * The Director's adversarial game, as Minimax sees it.
 *
 *   MAX = the Director: plays one horror event (or WAIT) per round.
 *   MIN = a MODELED coping response of the player: FOCUS, BRACE or DISTRACT.
 *         It is the worst case for the Director, NOT a prediction of what a human will do.
 *
 * State: the player's pressure ("strain", 0..1), which events are cooling down, recent history,
 * the glass-room scene (who is in the pane, whether the close contact is spent, how long the room
 * still needs to settle) and the score so far. Utility at a leaf = accumulated score. Each round:
 *   + pace fit    : how close pressure ends to the target for the current threat level
 *   + variety     : a different category from last round
 *   + quiet       : waiting right after an event (the room is allowed to settle)
 *   - repetition  : the same event again within the last 6 rounds
 *   - overload    : pressure above 0.9 (unfair: the player cannot respond)
 *   - spent       : using the close contact when this participant already had it last attempt
 * A Hollow in the pane keeps applying pressure every round, even when the Director waits
 * (presence), so waiting is a real option once someone is at the glass.
 *
 * ALL NUMBERS ARE DESIGN ASSUMPTIONS, not measurements.
 */
export type Response = 'FOCUS' | 'BRACE' | 'DISTRACT';
export const RESPONSES: readonly Response[] = ['FOCUS', 'BRACE', 'DISTRACT'];
export const WAIT = 'WAIT';

export interface ModelParams {
  roundMs: number;
  depthRounds: number;
  /** Target pressure per threat rank (CALM..CRITICAL). */
  targetByRank: readonly number[];
  /** Converts an event's baseStrain into pressure units. */
  gain: number;
  /** Pressure the player sheds each round, and extra when the Director waits. */
  recovery: number;
  waitRecovery: number;
  /** Same category twice in a row is less effective (habituation). */
  habituation: number;
  overloadAt: number;
  rewards: { variety: number; repetition: number; overload: number; quiet: number };
  /** Pressure per round from a Hollow in the pane, by pose. */
  presence: { listening: number; contact: number };
  /** Rounds after a sighting before contact is allowed (no snapping between poses). */
  noSnapRounds: number;
  /** How many past rounds count for the repetition penalty. */
  memoryRounds: number;
}

export const DEFAULT_PARAMS: ModelParams = {
  roundMs: 4000,
  depthRounds: 3,
  targetByRank: [0.25, 0.45, 0.65, 0.80],
  gain: 2.5,
  recovery: 0.08,
  waitRecovery: 0.07,
  habituation: 0.7,
  overloadAt: 0.9,
  rewards: { variety: 0.2, repetition: 0.5, overload: 1.5, quiet: 0.35 },
  presence: { listening: 0.07, contact: 0.11 },
  noSnapRounds: 2,
  memoryRounds: 6,
};

/** How much each coping response dampens an event, by category/intensity. FOCUS also tires the player. */
function dampening(r: Response, f: EventFrame): number {
  switch (r) {
    case 'FOCUS': return f.category === 'visual' ? 0.75 : f.category === 'hybrid' ? 0.9 : 1;
    case 'BRACE': return f.intensity === 3 ? 0.5 : 1;
    case 'DISTRACT': return f.category === 'audio' ? 0.6 : f.category === 'hybrid' ? 0.85 : 1;
  }
}
const RESPONSE_COST: Record<Response, number> = { FOCUS: 0.02, BRACE: 0.03, DISTRACT: 0 };

export interface DState {
  ply: number;
  strain: number;
  score: number;
  /** Rounds until each frame (same index as the frames array) may be used again. */
  cooldown: number[];
  /** Ids of events played in recent rounds, newest last (WAIT is recorded too). */
  recent: string[];
  lastCategory: string;
  /** The Director's move awaiting the player's response, or null. */
  pending: string | null;
  pane: 'empty' | 'listening' | 'contact';
  /** Rounds since the pane last changed. */
  paneAge: number;
  closeSpent: boolean;
  /** Rounds of quiet still needed before the next event (room settling). */
  settle: number;
}

export interface RootInput {
  /** Starting pressure estimate and how strongly this player reacts (from the belief). */
  strain: number;
  sensitivity: number;
  threatRank: number;
  /** Events the Knowledge Base says are available right now (rule inference decides this). */
  availableNow: ReadonlySet<string>;
  /** Milliseconds since each event last ran, for cooldowns deeper in the tree. */
  executedAgoMs: Readonly<Record<string, number>>;
  recent?: string[];
  lastCategory?: string;
  /** Glass-room scene from the Knowledge Base. */
  pane?: 'empty' | 'listening' | 'contact';
  closeSpent?: boolean;
  /** Penalty for the contact family this run (this participant had it on their last attempt). */
  closePenalty?: number;
}

export class DirectorModel implements AdversarialGame<DState, string> {
  constructor(
    private input: RootInput,
    readonly params: ModelParams = DEFAULT_PARAMS,
    readonly frames: readonly EventFrame[] = EVENT_FRAMES,
  ) {}

  initial(): DState {
    const p = this.params;
    return {
      ply: 0,
      strain: clamp01(this.input.strain),
      score: 0,
      cooldown: this.frames.map((f) => {
        const ago = this.input.executedAgoMs[f.id];
        return ago === undefined ? 0 : Math.max(0, Math.ceil((f.cooldownMs - ago) / p.roundMs));
      }),
      recent: [...(this.input.recent ?? [])].slice(-this.params.memoryRounds),
      lastCategory: this.input.lastCategory ?? 'none',
      pending: null,
      pane: this.input.pane ?? 'empty',
      paneAge: this.params.noSnapRounds, // the KB already enforced the root; deeper plies start free
      closeSpent: this.input.closeSpent ?? false,
      settle: 0,
    };
  }

  side(s: DState): Side { return s.ply % 2 === 0 ? 'MAX' : 'MIN'; }
  isTerminal(s: DState): boolean { return s.ply >= 2 * this.params.depthRounds; }
  utility(s: DState): number { return s.score; }
  label(a: string): string { return a; }

  actions(s: DState): string[] {
    if (this.side(s) === 'MIN') return [...RESPONSES];
    const out: string[] = [];
    this.frames.forEach((f, i) => {
      const allowed = s.ply === 0
        ? this.input.availableNow.has(f.id)               // the root obeys the Knowledge Base
        : s.cooldown[i] === 0 && f.minThreat <= this.input.threatRank && s.settle === 0 && this.sceneAllows(s, f); // deeper: model's own rules
      if (allowed) out.push(f.id);
    });
    out.push(WAIT);
    return out;
  }

  result(s: DState, a: string): DState {
    if (this.side(s) === 'MAX') return { ...s, ply: s.ply + 1, pending: a };
    return this.applyResponse(s, a as Response);
  }

  /** The same scene rules as the Knowledge Base, applied inside the search tree. */
  private sceneAllows(s: DState, f: EventFrame): boolean {
    if (f.family === 'sighting') return s.pane === 'empty';
    if (f.family === 'contact') return !s.closeSpent && !(s.pane === 'listening' && s.paneAge < this.params.noSnapRounds);
    return true;
  }

  /** Ordering heuristic: score so far, plus what this round would earn against a neutral player. */
  heuristic(s: DState): number {
    if (s.pending === null) return s.score;
    return this.applyResponse(s, null).score;
  }

  /** Breakdown of one round, for explanations in the Control Center. */
  stage(s: DState, response: Response | null): { strain: number; pace: number; variety: number; repetition: number; overload: number; quiet: number; spent: number } {
    const p = this.params;
    const move = s.pending!;
    const frame = this.frames.find((f) => f.id === move);
    let effect = 0;
    if (frame) {
      const habit = frame.category === s.lastCategory ? p.habituation : 1;
      effect = frame.baseStrain * p.gain * this.input.sensitivity * habit * (response ? dampening(response, frame) : 1);
    }
    const shed = p.recovery + (frame ? 0 : p.waitRecovery);
    // Whoever is in the pane after this move keeps pressing on the player, every round.
    const paneAfter = frame?.family === 'contact' ? 'contact' : frame?.family === 'sighting' && s.pane === 'empty' ? 'listening' : s.pane;
    const presence = paneAfter === 'empty' ? 0 : p.presence[paneAfter] * this.input.sensitivity;
    const strain = clamp01(s.strain - shed + effect + presence + (response ? RESPONSE_COST[response] : 0));
    const target = p.targetByRank[Math.max(0, Math.min(p.targetByRank.length - 1, this.input.threatRank))]!;
    const pace = Math.max(-1, 1 - 2 * Math.abs(strain - target));
    const variety = frame && frame.category !== s.lastCategory ? p.rewards.variety : 0;
    const repetition = frame && s.recent.includes(move) ? -p.rewards.repetition : 0;
    const overload = strain > p.overloadAt ? -p.rewards.overload : 0;
    const last = s.recent[s.recent.length - 1];
    const quiet = !frame && last !== undefined && last !== WAIT ? p.rewards.quiet : 0;
    const spent = frame?.family === 'contact' ? -(this.input.closePenalty ?? 0) : 0;
    return { strain, pace, variety, repetition, overload, quiet, spent };
  }

  private applyResponse(s: DState, response: Response | null): DState {
    const st = this.stage(s, response);
    const move = s.pending!;
    const frame = this.frames.find((f) => f.id === move);
    const cooldown = s.cooldown.map((c, i) => (this.frames[i]!.id === move ? this.cooldownRounds(this.frames[i]!) : Math.max(0, c - 1)));
    return {
      ply: s.ply + 1,
      strain: st.strain,
      score: s.score + st.pace + st.variety + st.repetition + st.overload + st.quiet + st.spent,
      cooldown,
      recent: [...s.recent, move].slice(-this.params.memoryRounds),
      lastCategory: frame ? frame.category : s.lastCategory,
      pending: null,
      ...this.nextScene(s, frame),
    };
  }

  private nextScene(s: DState, frame: EventFrame | undefined): Pick<DState, 'pane' | 'paneAge' | 'closeSpent' | 'settle'> {
    const settle = frame ? Math.ceil((frame.durationMs + frame.settleMs) / this.params.roundMs) - 1 : Math.max(0, s.settle - 1);
    if (frame?.family === 'contact') return { pane: 'contact', paneAge: 0, closeSpent: true, settle };
    if (frame?.family === 'sighting' && s.pane === 'empty') return { pane: 'listening', paneAge: 0, closeSpent: s.closeSpent, settle };
    return { pane: s.pane, paneAge: s.paneAge + 1, closeSpent: s.closeSpent, settle };
  }

  /** Rounds still blocked at the NEXT decision after playing f now (it ran one round ago by then). */
  private cooldownRounds(f: EventFrame): number { return Math.max(0, Math.ceil(f.cooldownMs / this.params.roundMs) - 1); }
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
