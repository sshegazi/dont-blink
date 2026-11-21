import { describe, it, expect } from 'vitest';
import { alphaBeta, minimax, type AdversarialGame, type Side, type TreeNode } from '../src/ai/search/minimax';

/** A game defined by a nested array: numbers are leaves, arrays are internal nodes. */
type T = number | T[];
interface S { node: T; side: Side; path: string }
class TreeGame implements AdversarialGame<S, number> {
  constructor(private noise: (leaf: number) => number = (x) => x) {}
  side(s: S) { return s.side; }
  actions(s: S) { return Array.isArray(s.node) ? s.node.map((_, i) => i) : []; }
  result(s: S, a: number): S { return { node: (s.node as T[])[a]!, side: s.side === 'MAX' ? 'MIN' : 'MAX', path: `${s.path}${a}` }; }
  isTerminal(s: S) { return !Array.isArray(s.node); }
  utility(s: S) { return s.node as number; }
  label(a: number) { return `move${a}`; }
  // A deliberately imperfect estimate: ordering quality changes, results must not.
  heuristic(s: S) { return Array.isArray(s.node) ? 0 : this.noise(s.node as number); }
}
const root = (t: T): S => ({ node: t, side: 'MAX', path: '' });

// Textbook example: MAX root, three MIN nodes. Value is 3.
const BOOK: T = [[3, 12, 8], [2, 4, 6], [14, 5, 2]];

describe('Minimax and Alpha-Beta on the textbook tree', () => {
  it('both find the value 3 and the same best move', () => {
    const g = new TreeGame();
    const mm = minimax(g, root(BOOK));
    const ab = alphaBeta(g, root(BOOK), { ordering: false });
    expect(mm.value).toBe(3);
    expect(ab.value).toBe(3);
    expect(ab.nearOptimal).toEqual(['move0']);
  });
  it('Alpha-Beta visits fewer nodes: 11 of 13 here (leaves 4 and 6 are pruned)', () => {
    const g = new TreeGame();
    expect(minimax(g, root(BOOK)).nodes).toBe(13);
    const ab = alphaBeta(g, root(BOOK), { ordering: false });
    expect(ab.nodes).toBe(11);
    expect(ab.cutoffs).toBeGreaterThan(0);
  });
  it('records the tree with the pruned leaves marked', () => {
    const ab = alphaBeta(new TreeGame(), root(BOOK), { ordering: false, tree: { maxDepth: 3, maxNodes: 100 } });
    const second = ab.tree!.children[1]!;
    expect(second.cutoff).toBe(true);
    expect(second.children.map((c) => c.pruned)).toEqual([false, true, true]);
    expect(second.value).toBe(2); // fail-soft: an upper bound, which is all the root needs
  });
  it('rejects a MIN root', () => {
    expect(() => minimax(new TreeGame(), { node: BOOK, side: 'MIN', path: '' })).toThrow();
    expect(() => alphaBeta(new TreeGame(), { node: BOOK, side: 'MIN', path: '' })).toThrow();
  });
});

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function randomTree(rnd: () => number, depth: number): T {
  if (depth === 0) return Math.floor(rnd() * 10); // small integers on purpose: many ties
  const n = 2 + Math.floor(rnd() * 3);
  return Array.from({ length: n }, () => randomTree(rnd, depth - 1));
}

describe('Alpha-Beta never changes the answer (200 random trees)', () => {
  const rnd = seeded(42);
  const trees = Array.from({ length: 200 }, () => randomTree(rnd, 4));
  for (const eps of [0, 1, 2.5]) {
    it(`same value and same near-optimal set, epsilon ${eps}, with and without ordering`, () => {
      for (const t of trees) {
        const g = new TreeGame((x) => x + Math.sin(x * 7) * 3); // misleading ordering heuristic
        const mm = minimax(g, root(t), { epsilon: eps });
        for (const ordering of [true, false]) {
          const ab = alphaBeta(g, root(t), { epsilon: eps, ordering });
          expect(ab.value).toBe(mm.value);
          expect([...ab.nearOptimal].sort()).toEqual([...mm.nearOptimal].sort());
          expect(ab.nodes).toBeLessThanOrEqual(mm.nodes);
        }
      }
    });
  }
  it('prunes a lot on average, and good ordering prunes more than none', () => {
    let mmN = 0, ordN = 0, rawN = 0;
    const perfect = new TreeGame(); // heuristic = the true leaf value
    for (const t of trees) {
      mmN += minimax(perfect, root(t)).nodes;
      ordN += alphaBeta(perfect, root(t), { ordering: true }).nodes;
      rawN += alphaBeta(perfect, root(t), { ordering: false }).nodes;
    }
    expect(ordN).toBeLessThan(rawN);
    expect(rawN).toBeLessThan(mmN);
  });
});

describe('tree recording limits', () => {
  it('respects maxNodes and says so', () => {
    const rnd = seeded(7);
    const ab = alphaBeta(new TreeGame(), root(randomTree(rnd, 5)), { tree: { maxDepth: 5, maxNodes: 20 } });
    const count = (n: TreeNode): number => 1 + n.children.reduce((a, c) => a + count(c), 0);
    expect(count(ab.tree!)).toBeLessThanOrEqual(20);
    expect(ab.treeTruncated).toBe(true);
  });
});
