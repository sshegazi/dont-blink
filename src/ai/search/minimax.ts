/**
 * Generic two-player zero-sum search: plain Minimax and Alpha-Beta pruning.
 * No knowledge of the game lives here, so the same code is tested on tiny hand-made trees
 * and on the Director's model (directorModel.ts).
 *
 * Convention: utility is always from MAX's point of view. MAX maximizes it, MIN minimizes it.
 * The root must be a MAX node (the Director is MAX).
 */
export type Side = 'MAX' | 'MIN';

export interface AdversarialGame<S, A> {
  side(s: S): Side;
  actions(s: S): A[];
  result(s: S, a: A): S;
  isTerminal(s: S): boolean;
  /** Value of a terminal state for MAX. */
  utility(s: S): number;
  label(a: A): string;
  /**
   * Cheap estimate of a state's value for MAX, used only to ORDER moves for Alpha-Beta.
   * It never changes the result, only how early cut-offs happen. Defaults to utility().
   */
  heuristic?(s: S): number;
}

export interface TreeNode {
  id: number;
  side: Side | 'LEAF';
  /** The action that led here (empty for the root). */
  action: string;
  alpha: number;
  beta: number;
  value: number | null;
  /** True when this node was never searched because a cut-off made it irrelevant. */
  pruned: boolean;
  /** True when this node stopped looking at its remaining children (alpha >= beta). */
  cutoff: boolean;
  children: TreeNode[];
}

export interface TreeOptions {
  /** Record nodes down to this depth (root = 0). Deeper nodes are only counted. */
  maxDepth: number;
  /** Hard cap on recorded nodes, to keep the tree readable and light. */
  maxNodes: number;
}

export interface SearchOptions {
  /** Order children by the heuristic before searching (best first). Default true. */
  ordering?: boolean;
  /** Root actions within this much of the best value are all reported as near-optimal. */
  epsilon?: number;
  tree?: TreeOptions;
}

export interface RootChild { action: string; value: number; exact: boolean }

export interface SearchResult {
  /** Minimax value of the root. */
  value: number;
  /** Every root action with the value found for it. `exact` is false for pruned bounds. */
  children: RootChild[];
  /** Labels of root actions whose exact value is within epsilon of the best. */
  nearOptimal: string[];
  nodes: number;
  cutoffs: number;
  tree: TreeNode | null;
  treeTruncated: boolean;
}

const TIE = 1e-9;

interface Kid<S, A> { a: A; s: S; h: number }

function kids<S, A>(g: AdversarialGame<S, A>, s: S, side: Side, ordering: boolean): Kid<S, A>[] {
  const list = g.actions(s).map((a) => {
    const c = g.result(s, a);
    return { a, s: c, h: ordering ? (g.heuristic ? g.heuristic(c) : g.utility(c)) : 0 };
  });
  if (ordering) list.sort((x, y) => (side === 'MAX' ? y.h - x.h : x.h - y.h));
  return list;
}

/** Plain Minimax: visits every node. The reference the Alpha-Beta result is checked against. */
export function minimax<S, A>(g: AdversarialGame<S, A>, root: S, opts: SearchOptions = {}): SearchResult {
  if (g.side(root) !== 'MAX') throw new Error('The root must be a MAX node');
  let nodes = 0;
  const rec = (s: S): number => {
    nodes++;
    if (g.isTerminal(s)) return g.utility(s);
    const side = g.side(s);
    let v = side === 'MAX' ? -Infinity : Infinity;
    for (const k of kids(g, s, side, false)) {
      const c = rec(k.s);
      v = side === 'MAX' ? Math.max(v, c) : Math.min(v, c);
    }
    return v;
  };
  nodes++; // the root itself
  const children: RootChild[] = kids(g, root, 'MAX', false).map((k) => ({ action: g.label(k.a), value: rec(k.s), exact: true }));
  const best = Math.max(...children.map((c) => c.value));
  return {
    value: best, children,
    nearOptimal: children.filter((c) => c.value >= best - (opts.epsilon ?? 0) - TIE).map((c) => c.action),
    nodes, cutoffs: 0, tree: null, treeTruncated: false,
  };
}

/**
 * Alpha-Beta pruning (fail-soft) with optional move ordering and an inspectable tree.
 *
 * Near-optimal root moves: plain Alpha-Beta only gives the best move an exact value; the others are
 * bounds. To still sample among near-optimal moves, each root child is searched with the window
 * (best - epsilon, +inf). A child that lands inside the window has an exact value; one that falls
 * below it cannot be within epsilon of the best, so it is correctly pruned.
 */
export function alphaBeta<S, A>(g: AdversarialGame<S, A>, root: S, opts: SearchOptions = {}): SearchResult {
  if (g.side(root) !== 'MAX') throw new Error('The root must be a MAX node');
  const ordering = opts.ordering ?? true;
  const eps = opts.epsilon ?? 0;
  const t = opts.tree;
  let nodes = 0, cutoffs = 0, nextId = 0, recorded = 0, truncated = false;

  const mk = (side: Side | 'LEAF', action: string, alpha: number, beta: number): TreeNode | null => {
    if (recorded >= (t?.maxNodes ?? 0)) { truncated = true; return null; }
    recorded++;
    return { id: nextId++, side, action, alpha, beta, value: null, pruned: false, cutoff: false, children: [] };
  };

  const rec = (s: S, alpha: number, beta: number, depth: number, node: TreeNode | null): number => {
    nodes++;
    if (g.isTerminal(s)) {
      const u = g.utility(s);
      if (node) node.value = u;
      return u;
    }
    const side = g.side(s);
    const list = kids(g, s, side, ordering);
    let v = side === 'MAX' ? -Infinity : Infinity;
    for (let i = 0; i < list.length; i++) {
      const k = list[i]!;
      const childNode = node && depth + 1 <= t!.maxDepth
        ? mk(g.isTerminal(k.s) ? 'LEAF' : g.side(k.s), g.label(k.a), alpha, beta) : null;
      if (childNode) node!.children.push(childNode);
      const c = rec(k.s, alpha, beta, depth + 1, childNode);
      if (side === 'MAX') { v = Math.max(v, c); alpha = Math.max(alpha, v); }
      else { v = Math.min(v, c); beta = Math.min(beta, v); }
      if (alpha >= beta) {
        cutoffs++;
        if (node) {
          node.cutoff = true;
          if (depth + 1 <= t!.maxDepth) {
            for (let j = i + 1; j < list.length; j++) {
              const stub = mk(g.isTerminal(list[j]!.s) ? 'LEAF' : g.side(list[j]!.s), g.label(list[j]!.a), alpha, beta);
              if (stub) { stub.pruned = true; node.children.push(stub); }
            }
          }
        }
        break;
      }
    }
    if (node) { node.value = v; node.alpha = alpha; node.beta = beta; }
    return v;
  };

  nodes++; // root
  const rootNode = t ? mk('MAX', '', -Infinity, Infinity) : null;
  const children: RootChild[] = [];
  let best = -Infinity;
  for (const k of kids(g, root, 'MAX', ordering)) {
    const window = best === -Infinity ? -Infinity : best - eps - TIE;
    const childNode = rootNode && t && 1 <= t.maxDepth ? mk(g.isTerminal(k.s) ? 'LEAF' : g.side(k.s), g.label(k.a), window, Infinity) : null;
    if (childNode) rootNode!.children.push(childNode);
    const v = rec(k.s, window, Infinity, 1, childNode);
    children.push({ action: g.label(k.a), value: v, exact: v > window });
    best = Math.max(best, v);
  }
  if (rootNode) { rootNode.value = best; }
  return {
    value: best, children,
    nearOptimal: children.filter((c) => c.exact && c.value >= best - eps - TIE).map((c) => c.action),
    nodes, cutoffs, tree: rootNode, treeTruncated: truncated,
  };
}
