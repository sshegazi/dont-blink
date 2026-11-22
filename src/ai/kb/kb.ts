/**
 * Knowledge base + forward-chaining inference engine.
 *
 * Representation
 *   Facts are ground predicates:      survival(23000)   threat(UNEASY)   unavailable(close_contact,cooldown)
 *   Rules are Horn-clause-like:        IF condition AND condition ... THEN fact ...
 *   Variables start with "?"  ("?x"); "?_" matches anything without binding.
 *
 * Inference
 *   Base facts (percepts, set by the agent) persist. DERIVED facts are recomputed from scratch on every
 *   infer(), by forward chaining to a fixpoint, stratum by stratum. Recomputing means a derived fact
 *   disappears the moment its support does (simple truth maintenance), and every derived fact records
 *   which rule produced it and which facts supported it, so any conclusion can be explained (why()).
 *
 * Rule-writing constraints (documented because the engine relies on them)
 *   - Negation is "negation as failure" and must only mention predicates from percepts or from an
 *     EARLIER stratum. Put such rules in a higher stratum number.
 *   - Comparisons and negations must come after the conditions that bind their variables.
 *
 * No React and no DOM in here, so every part can be unit-tested.
 */
export type Term = string | number | boolean;
export type Bindings = Record<string, Term>;
export interface Pattern { pred: string; args: Term[] }
export type Op = '<' | '<=' | '>' | '>=' | '==' | '!=';
export type Condition =
  | { kind: 'fact'; pattern: Pattern; negated: boolean }
  | { kind: 'cmp'; left: Term; op: Op; right: Term };
export interface Rule {
  id: string;
  description: string;
  stratum: number;
  conditions: Condition[];
  effects: Pattern[];
}

export const isVar = (t: Term): t is string => typeof t === 'string' && t.startsWith('?');
export const factKey = (pred: string, args: Term[]) => `${pred}(${args.join(',')})`;

// Small helpers so rules read like logic.
export const pat = (pred: string, ...args: Term[]): Pattern => ({ pred, args });
export const when = (pred: string, ...args: Term[]): Condition => ({ kind: 'fact', pattern: pat(pred, ...args), negated: false });
export const not = (pred: string, ...args: Term[]): Condition => ({ kind: 'fact', pattern: pat(pred, ...args), negated: true });
export const cmp = (left: Term, op: Op, right: Term): Condition => ({ kind: 'cmp', left, op, right });

export interface StoredFact {
  pred: string; args: Term[]; key: string;
  origin: 'base' | 'derived';
  rule?: string;        // derived only: the rule that produced it
  supports: string[];   // derived only: keys of the facts it was derived from
}
export interface Firing { ruleId: string; bindings: Bindings; supports: string[]; derived: string[] }
export interface InferenceResult { firings: Firing[]; added: string[]; removed: string[]; passes: number }
export interface WhyNode { fact: string; origin: 'base' | 'derived'; rule?: string; because: WhyNode[] }

export function describePattern(p: Pattern): string {
  return p.args.length ? `${p.pred}(${p.args.join(', ')})` : p.pred;
}
export function describeRule(r: Rule): string {
  const conds = r.conditions.map((c) =>
    c.kind === 'cmp' ? `${c.left} ${c.op} ${c.right}` : `${c.negated ? 'NOT ' : ''}${describePattern(c.pattern)}`);
  return `IF ${conds.join(' AND ')} THEN ${r.effects.map(describePattern).join(', ')}`;
}

const compare = (a: Term, op: Op, b: Term): boolean => {
  switch (op) {
    case '==': return a === b;
    case '!=': return a !== b;
    default: {
      if (typeof a !== 'number' || typeof b !== 'number') return false;
      return op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b;
    }
  }
};

export class KnowledgeBase {
  private base = new Map<string, StoredFact>();
  private derived = new Map<string, StoredFact>();

  constructor(private rules: Rule[] = []) {}
  getRules(): readonly Rule[] { return this.rules; }

  // ---- fact management ----------------------------------------------------
  assert(pred: string, ...args: Term[]): void {
    const key = factKey(pred, args);
    this.base.set(key, { pred, args, key, origin: 'base', supports: [] });
  }
  retract(pred: string, ...args: Term[]): void { this.base.delete(factKey(pred, args)); }
  retractAll(pred: string): void {
    for (const [k, f] of this.base) if (f.pred === pred) this.base.delete(k);
  }
  /** For single-valued predicates such as survival(ms): replace any previous value. */
  set(pred: string, ...args: Term[]): void { this.retractAll(pred); this.assert(pred, ...args); }

  has(pred: string, ...args: Term[]): boolean {
    const k = factKey(pred, args);
    return this.base.has(k) || this.derived.has(k);
  }
  facts(): StoredFact[] { return [...this.base.values(), ...this.derived.values()]; }

  /** Query: every way to make the pattern true. ask(pat('threat','?l')) -> [{ '?l': 'UNEASY' }] */
  ask(p: Pattern): Bindings[] {
    const out: Bindings[] = [];
    for (const f of this.facts()) {
      const b = this.unify(p, f, {});
      if (b) out.push(b);
    }
    return out;
  }

  // ---- inference ------------------------------------------------------------
  infer(): InferenceResult {
    const before = new Set(this.derived.keys());
    this.derived.clear();
    const firings: Firing[] = [];
    let passes = 0;
    const strata = [...new Set(this.rules.map((r) => r.stratum))].sort((a, b) => a - b);

    for (const s of strata) {
      const rules = this.rules.filter((r) => r.stratum === s);
      for (let changed = true, guard = 0; changed && guard < 50; guard++) {
        changed = false; passes++;
        for (const rule of rules) {
          for (const sol of this.solve(rule.conditions, 0, {}, [])) {
            const newKeys: string[] = [];
            for (const eff of rule.effects) {
              const args = eff.args.map((a) => (isVar(a) ? sol.b[a] : a));
              if (args.some((a) => a === undefined)) continue; // unbound variable: rule is malformed, skip safely
              const key = factKey(eff.pred, args as Term[]);
              if (this.base.has(key) || this.derived.has(key)) continue;
              this.derived.set(key, { pred: eff.pred, args: args as Term[], key, origin: 'derived', rule: rule.id, supports: sol.supports });
              newKeys.push(key); changed = true;
            }
            if (newKeys.length) firings.push({ ruleId: rule.id, bindings: sol.b, supports: sol.supports, derived: newKeys });
          }
        }
      }
    }
    const now = new Set(this.derived.keys());
    return {
      firings, passes,
      added: [...now].filter((k) => !before.has(k)),
      removed: [...before].filter((k) => !now.has(k)),
    };
  }

  /** Explanation of how a fact is known: a tree down to percepts. */
  why(key: string): WhyNode | null {
    const f = this.base.get(key) ?? this.derived.get(key);
    if (!f) return null;
    return {
      fact: key, origin: f.origin, rule: f.rule,
      because: f.supports.map((s) => this.why(s)).filter((n): n is WhyNode => n !== null),
    };
  }

  // ---- internals ------------------------------------------------------------
  private unify(p: Pattern, f: StoredFact, b: Bindings): Bindings | null {
    if (p.pred !== f.pred || p.args.length !== f.args.length) return null;
    const nb: Bindings = { ...b };
    for (let i = 0; i < p.args.length; i++) {
      const t = p.args[i]!, a = f.args[i]!;
      if (t === '?_') continue;
      if (isVar(t)) {
        if (t in nb) { if (nb[t] !== a) return null; } else nb[t] = a;
      } else if (t !== a) return null;
    }
    return nb;
  }

  private resolve(t: Term, b: Bindings): Term | undefined { return isVar(t) ? b[t] : t; }

  private *solve(conds: Condition[], i: number, b: Bindings, supports: string[]): Generator<{ b: Bindings; supports: string[] }> {
    if (i === conds.length) { yield { b, supports }; return; }
    const c = conds[i]!;
    if (c.kind === 'cmp') {
      const l = this.resolve(c.left, b), r = this.resolve(c.right, b);
      if (l !== undefined && r !== undefined && compare(l, c.op, r)) yield* this.solve(conds, i + 1, b, supports);
      return;
    }
    if (c.negated) {
      const exists = this.facts().some((f) => this.unify(c.pattern, f, b) !== null);
      if (!exists) yield* this.solve(conds, i + 1, b, supports);
      return;
    }
    for (const f of this.facts()) {
      const nb = this.unify(c.pattern, f, b);
      if (nb) yield* this.solve(conds, i + 1, nb, [...supports, f.key]);
    }
  }
}
