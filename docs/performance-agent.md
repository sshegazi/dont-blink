# Performance Agent: results and the player-performance model (Phase 8)

Course topics: **intelligent agents (PEAS), learning from experience / modeling from data, reasoning under uncertainty (empirical survival estimate)**.

## PEAS

| | |
|---|---|
| **Performance** | Every blink-ended run is stored exactly once, ranks and personal bests are correct, nothing beyond the allowed fields is stored |
| **Environment** | The event bus, the browser's IndexedDB on this laptop |
| **Actuators** | Stored results, `RESULT_SAVED`, the leaderboard, the live comparison on the game screen, the survival model in the Control Center |
| **Sensors** | `EXPERIMENT_STARTED` (who), `EXPERIMENT_TERMINATED` (how long, how it ended) from the Orchestrator |

## What is stored (CLAUDE.md rule 4)

Per run: **name, survival time, timestamp, session id**. Nothing else. `sanitize()` strips any other field before writing; a test feeds it extra fields (including a fake image) and checks they are gone. Voided runs (tracking lost too long) are never stored. Data stays in this browser's IndexedDB; if IndexedDB is unavailable, results are kept in memory and the Control Center shows a warning.

## What is derived (`src/agents/performance/stats.ts`, pure functions)

- **Leaderboard:** best attempt per participant, longest first. "Ada", " ada ", "ADA" are one participant. Ties go to whoever set the time first.
- **Run assessment:** rank, number of participants, attempt number, personal best (strictly longer than the previous best), share of all other attempts outlasted.
- **Survival curve S(t):** the share of subjects whose eyes were still open at time t. This is the **player-performance model**. All stored runs ended in a blink (no censoring), so this empirical curve equals the Kaplan-Meier estimate.
- **Live standing:** during a run the game shows "ahead of X% of attempts", which is 1 − S(t), and "next to beat", the closest best time above the player's.

## Flow

```
Orchestrator --EXPERIMENT_STARTED--> Performance (remembers the name for that session)
Orchestrator --EXPERIMENT_TERMINATED {cause: blink}--> Performance --store--> IndexedDB
                                                       Performance --RESULT_SAVED {rank, personalBest}--> bus
```

Saving is asynchronous and queued, so a run that ends before stored results have finished loading is saved after the load, and the blink fast path never waits for storage. If a save fails, the player still sees their result and the Control Center shows the error.

## Testing

`tests/performanceAgent.test.ts` (20 tests): statistics (name matching, ties, ranks, personal best, percentile, next to beat, summary, survival curve, and S(t) + outlasting = 1), the IndexedDB store with `fake-indexeddb` (persists across instances like a reload, overwrites by session id, keeps only the four fields), and the agent (saves blink runs, ignores voided runs, personal bests across attempts, loads earlier results, slow storage, failing storage, anonymous names, clear-all).

## Honest limits

- A participant is identified by name only, so two different people who type the same name share a leaderboard row. (Storing anything more would break rule 4.)
- Voided runs would be **censored** observations (the subject lasted at least that long). Rule 4 forbids storing a flag to mark them, so they are left out of S(t). With many voids, S(t) slightly underestimates how long subjects last.
- Clearing the browser's site data deletes the results. Admin Mode (`admin-mode.md`) exports CSV and JSON, imports a JSON backup, and deletes single results or all of them. In testing mode runs are not stored.
