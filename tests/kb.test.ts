import { describe, it, expect } from 'vitest';
import { KnowledgeBase, cmp, not, pat, when, type Rule } from '../src/ai/kb/kb';

const rule = (id: string, stratum: number, conditions: Rule['conditions'], effects: Rule['effects']): Rule =>
  ({ id, description: id, stratum, conditions, effects });

describe('KnowledgeBase: facts and queries', () => {
  it('asserts, queries with variables, and retracts', () => {
    const kb = new KnowledgeBase();
    kb.assert('parent', 'ann', 'bob');
    kb.assert('parent', 'ann', 'cy');
    expect(kb.ask(pat('parent', 'ann', '?c')).map((b) => b['?c']).sort()).toEqual(['bob', 'cy']);
    kb.retract('parent', 'ann', 'bob');
    expect(kb.has('parent', 'ann', 'bob')).toBe(false);
  });
  it('set() keeps a single-valued predicate single-valued', () => {
    const kb = new KnowledgeBase();
    kb.set('survival', 100); kb.set('survival', 200);
    expect(kb.ask(pat('survival', '?s'))).toEqual([{ '?s': 200 }]);
  });
  it('repeated variables must unify to the same value', () => {
    const kb = new KnowledgeBase();
    kb.assert('edge', 'a', 'a'); kb.assert('edge', 'a', 'b');
    expect(kb.ask(pat('edge', '?x', '?x'))).toHaveLength(1);
  });
});

describe('KnowledgeBase: forward chaining', () => {
  it('derives facts and chains through several rules to a fixpoint', () => {
    const kb = new KnowledgeBase([
      rule('R1', 0, [when('parent', '?x', '?y')], [pat('ancestor', '?x', '?y')]),
      rule('R2', 0, [when('ancestor', '?x', '?y'), when('parent', '?y', '?z')], [pat('ancestor', '?x', '?z')]),
    ]);
    kb.assert('parent', 'a', 'b'); kb.assert('parent', 'b', 'c'); kb.assert('parent', 'c', 'd');
    kb.infer();
    expect(kb.has('ancestor', 'a', 'd')).toBe(true);
    expect(kb.ask(pat('ancestor', 'a', '?z'))).toHaveLength(3);
  });
  it('supports numeric comparisons', () => {
    const kb = new KnowledgeBase([rule('R', 0, [when('n', '?v'), cmp('?v', '>=', 10), cmp('?v', '<', 20)], [pat('band', 'mid')])]);
    kb.set('n', 15); kb.infer(); expect(kb.has('band', 'mid')).toBe(true);
    kb.set('n', 25); kb.infer(); expect(kb.has('band', 'mid')).toBe(false);
  });
  it('negation as failure works across strata', () => {
    const kb = new KnowledgeBase([
      rule('BAD', 0, [when('thing', '?t'), when('broken', '?t')], [pat('unusable', '?t')]),
      rule('OK', 1, [when('thing', '?t'), not('unusable', '?t')], [pat('usable', '?t')]),
    ]);
    kb.assert('thing', 'a'); kb.assert('thing', 'b'); kb.assert('broken', 'b');
    kb.infer();
    expect(kb.has('usable', 'a')).toBe(true);
    expect(kb.has('usable', 'b')).toBe(false);
  });
  it('derived facts vanish when their support is retracted (truth maintenance)', () => {
    const kb = new KnowledgeBase([rule('R', 0, [when('p')], [pat('q')])]);
    kb.assert('p'); kb.infer(); expect(kb.has('q')).toBe(true);
    kb.retract('p');
    const r = kb.infer();
    expect(kb.has('q')).toBe(false);
    expect(r.removed).toEqual(['q()']);
  });
  it('reports what was newly derived and which rule fired', () => {
    const kb = new KnowledgeBase([rule('R', 0, [when('p')], [pat('q')])]);
    kb.assert('p');
    const first = kb.infer();
    expect(first.added).toEqual(['q()']);
    expect(first.firings[0]).toMatchObject({ ruleId: 'R' });
    expect(kb.infer().added).toEqual([]); // nothing new the second time
  });
  it('does not loop forever on a self-feeding rule', () => {
    const kb = new KnowledgeBase([rule('R', 0, [when('p', '?x')], [pat('p', '?x')])]);
    kb.assert('p', 1);
    expect(() => kb.infer()).not.toThrow();
  });
});

describe('KnowledgeBase: explanations', () => {
  it('why() traces a derived fact back to the percepts that support it', () => {
    const kb = new KnowledgeBase([
      rule('A', 0, [when('x', '?v'), cmp('?v', '>', 5)], [pat('big')]),
      rule('B', 1, [when('big')], [pat('alarm')]),
    ]);
    kb.set('x', 9); kb.infer();
    const w = kb.why('alarm()')!;
    expect(w.rule).toBe('B');
    expect(w.because[0]!.fact).toBe('big()');
    expect(w.because[0]!.because[0]).toMatchObject({ fact: 'x(9)', origin: 'base' });
  });
  it('returns null for an unknown fact', () => {
    expect(new KnowledgeBase().why('nope()')).toBeNull();
  });
});
