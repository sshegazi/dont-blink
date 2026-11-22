import { alphaBeta, minimax, type TreeNode } from './minimax';
import { DirectorModel, DEFAULT_PARAMS, WAIT, type ModelParams, type RootInput } from './directorModel';
import { EVENT_FRAMES, type EventFrame } from '../kb/eventFrames';
import { expectedSensitivity, expectedStrain, mostLikely, type Belief } from '../belief/strainBelief';

/** One full Director decision: inputs in, chosen action and a complete explanation out. Pure. */
export interface PlanInput {
  belief: Belief;
  threatRank: number;
  availableNow: readonly string[];
  executedAgoMs: Readonly<Record<string, number>>;
  recent?: string[];
  lastCategory?: string;
  /** Glass-room scene (from the Knowledge Base) and the cross-attempt penalty for close contact. */
  pane?: 'empty' | 'listening' | 'contact';
  closeSpent?: boolean;
  closePenalty?: number;
  rng: () => number;
  /** Root actions within epsilon of the best are sampled uniformly (unpredictability). */
  epsilon?: number;
  /** Also run plain Minimax and compare (costs a few ms; proves pruning changes nothing). */
  verify?: boolean;
  params?: ModelParams;
  frames?: readonly EventFrame[];
}

export interface PlanCandidate { action: string; value: number; exact: boolean; nearOptimal: boolean }
export interface PlanResult {
  choice: string;
  candidates: PlanCandidate[];
  nearOptimal: string[];
  bestValue: number;
  tree: TreeNode | null;
  treeTruncated: boolean;
  stats: {
    alphaBetaNodes: number; cutoffs: number; minimaxNodes: number | null;
    unorderedNodes: number | null; ms: number; verified: boolean | null;
  };
  startStrain: number;
  sensitivity: number;
  mostLikely: string;
  explanation: string;
}

export function planDecision(inp: PlanInput): PlanResult {
  const params = inp.params ?? DEFAULT_PARAMS;
  const frames = inp.frames ?? EVENT_FRAMES;
  const epsilon = inp.epsilon ?? 0.08;
  const rootInput: RootInput = {
    strain: expectedStrain(inp.belief),
    sensitivity: expectedSensitivity(inp.belief),
    threatRank: inp.threatRank,
    availableNow: new Set(inp.availableNow),
    executedAgoMs: inp.executedAgoMs,
    recent: inp.recent, lastCategory: inp.lastCategory,
    pane: inp.pane, closeSpent: inp.closeSpent, closePenalty: inp.closePenalty,
  };
  const model = new DirectorModel(rootInput, params, frames);
  const root = model.initial();

  const t0 = performance.now();
  const ab = alphaBeta(model, root, { ordering: true, epsilon, tree: { maxDepth: 3, maxNodes: 400 } });
  const ms = performance.now() - t0;

  let minimaxNodes: number | null = null, unorderedNodes: number | null = null, verified: boolean | null = null;
  if (inp.verify) {
    const full = minimax(model, root, { epsilon });
    minimaxNodes = full.nodes;
    unorderedNodes = alphaBeta(model, root, { ordering: false, epsilon }).nodes;
    verified = Math.abs(full.value - ab.value) < 1e-9
      && [...full.nearOptimal].sort().join() === [...ab.nearOptimal].sort().join();
  }

  const near = new Set(ab.nearOptimal);
  const candidates = ab.children
    .map((c) => ({ ...c, nearOptimal: near.has(c.action) }))
    .sort((a, b) => b.value - a.value);
  const pick = ab.nearOptimal[Math.min(ab.nearOptimal.length - 1, Math.floor(inp.rng() * ab.nearOptimal.length))]!;

  const label = (id: string) => frames.find((f) => f.id === id)?.name ?? id;
  const explanation =
    `Belief says the player is most likely ${mostLikely(inp.belief).toLowerCase()} (start pressure ${rootInput.strain.toFixed(2)}, ` +
    `sensitivity ${rootInput.sensitivity.toFixed(2)}). Searching ${params.depthRounds} rounds ahead, the best line is worth ${ab.value.toFixed(2)}. ` +
    (ab.nearOptimal.length > 1
      ? `${ab.nearOptimal.length} actions are within ${epsilon} of it (${ab.nearOptimal.map(label).join(', ')}); one was sampled at random so the Director is not predictable. `
      : `Only ${label(ab.nearOptimal[0]!)} is within ${epsilon} of the best. `) +
    `Chosen: ${pick === WAIT ? 'WAIT (let the tension breathe)' : label(pick)}.`;

  return {
    choice: pick, candidates, nearOptimal: ab.nearOptimal, bestValue: ab.value,
    tree: ab.tree, treeTruncated: ab.treeTruncated,
    stats: { alphaBetaNodes: ab.nodes, cutoffs: ab.cutoffs, minimaxNodes, unorderedNodes, ms, verified },
    startStrain: rootInput.strain, sensitivity: rootInput.sensitivity, mostLikely: mostLikely(inp.belief), explanation,
  };
}
