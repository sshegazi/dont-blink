# Game Director: adversarial search and belief (Phase 5)

Course topics covered here: **adversarial search, Minimax, Alpha-Beta pruning, uncertainty (HMM belief), and a utility-based agent**. The Knowledge-Based Agent (Phase 4) feeds it; the Horror Agent (Phase 6, see horror-agent.md) executes what it chooses.

## The game being searched (`src/ai/search/directorModel.ts`)
| Part | Definition |
|---|---|
| MAX | The Director. Each round it plays one horror event from the library, or WAIT |
| MIN | A *modeled* coping response of the player: FOCUS, BRACE or DISTRACT. The worst case for the Director, **not a prediction of what a human will do** |
| State | Player pressure 0..1, per-event cooldown (in rounds), the last 3 events, last category, score so far |
| Depth | 3 rounds = 6 plies (a round is 4 s of survival time) |
| Utility (leaf) | Score accumulated along the path |

**Score per round** = pace fit `1 - 2|pressure - target|` + variety (+0.2, new category) - repetition (-0.5, same event in last 3 rounds) - overload (-1.5, pressure above 0.9).
Targets by threat level: CALM 0.25, UNEASY 0.45, DANGER 0.65, CRITICAL 0.80.
Event effect on pressure = `baseStrain x 2.5 x sensitivity x habituation x response dampening`; the player sheds 0.08 per round (0.15 if the Director waits).
Responses: FOCUS dampens visual events and tires the player slightly, BRACE halves intensity-3 events, DISTRACT dampens audio and hybrid events.

Why a zero-sum game: the Director wants the pressure to follow the target; the modeled player is the worst case against that goal. This is a deliberate simplification so that Minimax applies; it is a **model**, and says nothing about real players.

## Search (`src/ai/search/minimax.ts`, generic and game-independent)
- `minimax`: visits every node. Used as the reference answer.
- `alphaBeta`: fail-soft pruning with **move ordering** (children sorted by a cheap heuristic: best first for MAX, worst first for MIN) and a **recorded tree** (first 3 plies, pruned branches kept as stubs).
- **Near-optimal sampling.** Plain Alpha-Beta gives only the best move an exact value; the others are bounds. To sample among moves within epsilon of the best (the Admin setting *Variety*, 0.2 at factory settings; the planner's own default of 0.08 is what most tests use), each root child is searched with the window `(best - epsilon, +inf)`. A child inside the window gets an exact value; one below it cannot be near-optimal, so cutting it off is correct. One near-optimal move is then picked at random (injected RNG). This is what makes the Director unpredictable without playing bad moves.
- **Correctness evidence (tests):** on 600 random game trees (200 trees x 3 epsilons, with and without ordering, with a deliberately misleading ordering heuristic) Alpha-Beta returns the same value and the same near-optimal set as plain Minimax. On the real Director model the same check runs at all four threat levels with three beliefs. Mutation check: loosening the cut-off condition makes 5 tests fail.
- Effort on the real model, measured on 22 November 2026 with the Director's factory settings (3 s rounds, 3 rounds ahead, epsilon 0.2), every one of the 15 events of that time available and three different beliefs: at the highest threat Alpha-Beta visits about 600 to 830 nodes against 7,145 for plain Minimax (88% to 92% fewer); at the lowest threat about 185 to 430 against 1,949. Move ordering saves a further 44% to 82% at the highest threat (without it Alpha-Beta visits about 1,470 to 3,280) and 25% to 60% at the lowest. In the running game the Knowledge Base also removes events that are on cooldown; that case was not measured. The earlier figure in this page (about 4,000 against 65,000) predates the horror overhaul and the pacing changes and no longer holds. Since then the event table grew to 21 (the playtest round); the effort was not re-measured with all 21.

## Belief (`src/ai/belief/strainBelief.ts`)
A Hidden Markov Model over the player's hidden strain: STEADY / STRAINED / FRAYING.
Observation per round = number of near-blink *episodes* from the Vision Agent (0 calm, 1 twitch, 2+ flutter). Consecutive near-blink frames count as one episode, so frame rate does not change the count.
Each round: **predict** (belief x transition, where a strong event shifts mass toward higher strain) then **update** (Bayes rule with the observation likelihood). The belief gives the search its starting pressure and the player's sensitivity.

## How it connects to the other agents
- **Knowledge-Based Agent -> Director:** the Director's root actions are exactly the events the rule base marks `available` (cooldown, busy and threat gate rules). Deeper in the tree the model applies the same cooldown and threat rules itself, using the same frame table.
- **Director -> bus:** `DIRECTOR_DECISION {id, choice}` for every decision, `HORROR_EVENT_SELECTED` for events (not WAIT).
- **Tracking loss:** the Director runs on survival time, which the Orchestrator pauses when the face is lost, so it freezes automatically.
- **Blink fast path:** untouched. The Director only selects events.

## Control Center (`#/control`)
Belief bars, the latest decision with its explanation, root-action values (exact or bound), search effort, the expandable search tree with pruned branches marked, decision history, and a **sandbox** that runs the search for any threat level and belief and also runs plain Minimax to show both give the same answer.

## Honest limits
- Every number (matrices, targets, gain, response dampening, reward weights) is a **design assumption**, chosen to be plausible and easy to change. None were fitted to human data.
- MIN is a worst-case model, not a model of human behavior.
- Plain Minimax is not run during live play (it would cost tens of ms per decision on the main thread); only the sandbox runs it. Live decisions show the Alpha-Beta numbers.
- Threat is held constant across the 3-round horizon.
- Execution moved to the Horror Agent in Phase 6 (`docs/horror-agent.md`).
- Known inconsistency, not yet changed: the Knowledge Agent's `playerState` rule counts near-blink *frames* (Phase 4), while the Director's belief counts *episodes*. Both are shown; the belief is the one the Director uses.
