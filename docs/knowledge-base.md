# Knowledge-Based Agent: representation, rules, inference

## Representation
- **Facts** are ground predicates: `survival(23000)`, `threat(UNEASY)`, `unavailable(jumpscare,cooldown)`.
  - *Base facts* are percepts the agent asserts from bus events (`phase`, `survival`, `tracking`, `blink`, `strainSigns`, `horrorBusy`, `sinceExecuted`).
  - *Derived facts* are conclusions the engine computes (`threat`, `threatRank`, `unavailable`, `available`, `playerState`, `action`, `needs`).
- **Frames** (`src/ai/kb/eventFrames.ts`) describe each horror event with named slots: category, intensity, baseStrain, duration, cooldown, minThreat. They become facts (`event`, `cooldownMs`, `minThreat`) and are the same table the Director and Horror Agent will use.
- **Rules** are data (`src/ai/kb/rules.ts`): `IF condition AND ... THEN fact ...`, with variables (`?x`), numeric comparisons and negation as failure.

## Inference (`src/ai/kb/kb.ts`)
Forward chaining to a fixpoint, one stratum at a time (negation may only refer to percepts or lower strata).
Derived facts are recomputed from scratch on every run, so a conclusion disappears when its support does.
Every derived fact records its rule and supporting facts, so `why(fact)` returns an explanation tree down to percepts.

## Rule base
| Rule | Meaning |
|---|---|
| THREAT-CALM/UNEASY/DANGER/CRITICAL | Survival time selects the difficulty state (boundaries from `config.ts`) |
| COOLDOWN | An event run more recently than its cooldown is unavailable |
| BUSY | While an event runs, no other event may start |
| THREAT-GATE | An event is unavailable below its minimum threat rank |
| AVAILABLE | An event with no reason to be unavailable is available (stratum 1) |
| TRACKING-LOST | Tracking lost during a run => `action(pause_run)`. Never a blink |
| BLINK | Confirmed blink during a run => `action(terminate_run)` |
| ESCALATION | Threat just rose => `needs(reevaluate_actions)` |
| PLAYER-STEADY / STRAINED / FRAYING | 0-2 / 3-5 / 6+ near-blink signs in the last 10 s |

## Honest limits
- BLINK and TRACKING-LOST are derived here so they can be inspected. The **Orchestrator's fast path** is what actually ends or pauses a run; the KB never sits in that critical path.
- "Near-blink sign" = an open-eye reading at or above 60% of the blink threshold, or a one-frame closure. The 60%, the 10 s window and the 3/6 cut-offs are **design assumptions**, not measured values.
- The Knowledge Agent must be constructed **before** the Orchestrator (see `src/runtime.ts`); a test enforces why.
