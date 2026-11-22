# Orchestrator: coordination, lifecycle and safety (Phase 7)

Course topics: **multi-agent systems (coordination by mediation), agent architecture, finite state machines, safety-critical fast paths**.

## Role

The Orchestrator owns the run. Agents never address each other; they publish on the event bus, and the Orchestrator applies the rules that span several agents.

```
 Vision ──percepts──▶ ┌──────────── Orchestrator ─────────────┐
                      │ FAST PATH   blink ⇒ eliminate (sync)   │
                      │ WATCHDOG    silent feed ⇒ freeze       │
 Director ─PROPOSED─▶ │ COORDINATOR policies ⇒ approve / veto  │ ─SELECTED─▶ Horror
          ◀─VETOED──  │ LIFECYCLE   session id, start, report  │
                      │ REGISTRY    agent probes ⇒ live status │
                      └────────────────────────────────────────┘
```

## 1. Fast path (unchanged)

`BLINK_CONFIRMED` during a run calls `game.eliminate()` in the same call stack. Nothing added in Phase 7 sits between the two; a test checks the run has ended before `emit()` returns.

## 2. Coordination by mediation (`src/orchestrator/coordinator.ts`)

The Director **proposes** (`HORROR_EVENT_PROPOSED`); it can no longer select directly. The Coordinator checks the proposal against policies, in order; the first that matches vetoes:

| # | Policy | Vetoes when |
|---|---|---|
| 1 | NOT-RUNNING | no run in progress |
| 2 | FROZEN | tracking is lost (whole game frozen) |
| 3 | SETTLE-IN | the run started less than 2 s ago (the Admin setting *Quiet start*) |
| 4 | RECOVERY | tracking came back less than 3 s ago (player repositioning) |
| 5 | OPERATOR-HOLD | the operator ticked "Hold all scares" |

Approved → `HORROR_EVENT_SELECTED` to the Horror Agent. Vetoed → `HORROR_EVENT_VETOED` back to the Director, which records **no pressure** for that round, so its HMM belief update stays honest (it does not think a scare happened when none did). Every arbitration is logged with the policy that decided.

**Why not in the Knowledge Base?** The KB reasons about the *game* (threat level, cooldowns, availability). These policies are about the *run* and fair treatment of the player, using information from several agents (tracking from Vision, time from the game clock, the operator). Keeping them in the mediator means each agent keeps one job.

## 3. Watchdog

If no camera percept (`EYES_OPEN`, `EYES_CLOSED_CANDIDATE`, `FACE_DETECTED`, `BLINK_CONFIRMED`) arrives for 1.5 s during a run, the Orchestrator raises `TRACKING_LOST {reason: 'stalled'}`, so every agent freezes the normal way. When percepts return, it sends one `FACE_DETECTED` so everyone unfreezes the same way. A stall counts against the same 5 s loss budget as any tracking loss.

Why it matters: a frozen camera can never produce a blink, so without the watchdog the timer would run forever. It also closes a gap found while building this phase: if the face is not usable when a run starts, the blink detector never reports tracking loss (it only does after first finding a face). The watchdog now pauses the run in that case too.

## 4. Lifecycle

- New session id per run; `EXPERIMENT_STARTED {sessionId, participant}`.
- `EXPERIMENT_TERMINATED {sessionId, survivalMs, cause}` with cause `blink` or `tracking_void` (`admin_reset` is used by the operator's cancel in Admin Mode; it never produces a score).
- A `RunReport` (survival, cause, whether it counts for the leaderboard, decisions, events played and cancelled, vetoes, tracking losses and lost time, feed stalls, peak threat, milestones). Phase 8 (Performance Agent) stores and ranks these.
- **Milestones:** each time the threat tier rises, the run reaches "Experiment phase II / III / IV" (milestones, not victories; the run stays endless). The game screen shows it for 3.5 s with a slow fade.

## 5. Agent registry

Agents register a read-only probe (`name`, `role`, `status()`). The game screen's "AI system" list and the Control Center's agent table come from the registry. The Vision entry shows `fault` when the feed is stalled.

## Testing

`tests/orchestratorPhase7.test.ts` (20 tests) covers each policy, the order of policies, the watchdog (stall, no false stall, recovery, budget), lifecycle messages, the report, milestones and the registry. Mutation checks: disabling the watchdog fails 3 tests; disabling the RECOVERY policy fails 2. The integration test now runs Director + Knowledge + Coordinator + Horror together for 3 simulated minutes (5 seeds).

## Honest limits

- The watchdog threshold (1.5 s) is a design choice. It sits well above the detector's 400 ms grace window, but it should be checked on the exhibition laptop.
- A rejection by the Horror Agent itself (busy or cooling down) is still not reported back to the Director. In the integration test this never happens, because the Knowledge Base enforces the same rules.
