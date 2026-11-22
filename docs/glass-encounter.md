# Glass encounter (Phase 8.5)

The active survival screen is now a photoreal observation corridor seen through a meshed window. The art and sound kit is in `public/assets/dont-blink/glass/` (made for this project; the brief is `docs/glass-encounter-brief.md`). The Phase 6 SVG visual events are retired; three synthesized sound events (whisper, distorted voice, silence) remain because they fit the room.

## Audit before building (as the brief asked)

One real decision traced through the code before any change (seed 4, 19 s, UNEASY): the Knowledge Base listed available events and blocked the jumpscare and fake error (`threat_too_low`); the Director's Alpha-Beta search (1,855 nodes, 879 cutoffs) scored distorted voice 3.18 … WAIT 2.16 and proposed distorted voice; the Coordinator approved; the Horror Agent played it. Findings that shaped this phase:

1. The Director almost never waited (6 events, 1 WAIT in 27 s). A room where a figure lingers needs quiet.
2. Nothing persisted between events, so "the subject stays in the pane" had nowhere to live.
3. The SVG effects clashed with photoreal art.

## The four choices, mapped to event ids

| Brief's choice | Event ids | Notes |
|---|---|---|
| Wait | `WAIT` | Rewarded right after an event (room settles); forced during a loud cue's settle time |
| Distant disturbance | `caster`, `latch` | The window stays empty. The latch toggles the far lamp; the lamp state is remembered |
| Quiet sighting | `sighting_silent`, `sighting_breath` | The listening pose STAYS in the pane. The breath leaves mist that lingers |
| Close contact | `close_contact` | CRITICAL threat only, stable tracking only, once per run. Impact, then the breath 0.44 s later. Stays until the run ends |
| (kept) | `whisper`, `distorted_voice`, `silence` | Synthesized |

## Persistent scene state

The Horror Agent owns `scene = { pane: empty | listening | contact, lamp: normal | dipped, mist }`. Script cues of kind `scene` change it, and it is announced on the bus as `SCENE_CHANGED`. It outlives events and is cleared when a run ends (along with pending cues and sounds). A listening pose never replaces contact (no snapping back).

## Knowledge Base rules added

| Rule | Makes unavailable |
|---|---|
| ROOM-SETTLING | every event, until the last event's settle time has passed |
| PANE-OCCUPIED | sightings, while someone is in the pane |
| CLOSE-SPENT | close contact, after it has happened this run |
| NO-SNAP | close contact, within 8 s of a sighting |
| CLOSE-NEEDS-TRACKING | close contact, until tracking has been stable for 10 s |

## Director (Minimax) changes

The search state now includes the pane, whether the close contact is spent, and the settle time, and applies the same rules deeper in the tree, so spending the close contact early has a cost the search can see. New scoring terms:

- **Presence:** a Hollow in the pane adds pressure every round, even when the Director waits. Escalation now comes from what stays, so waiting is a real option.
- **Quiet:** waiting right after an event is rewarded.
- **Spent:** if this participant had the close contact on their previous attempt, it is penalised this run. This is held in memory only, because rule 4 forbids storing anything beyond name, time, timestamp and session id.
- **Repetition memory:** the last 6 rounds (was 3). The sampling window ε is now 0.2 (was 0.08) for more variety between runs.

Simulation of 2-minute runs over 6 seeds: 12–14 waits out of 30 decisions (was about 1 in 7), different sequences per seed, close contact only after 75 s.

## Sound routing

```
room-tone.wav (18 s loop) ─▶ ambient gain ─┐
samples + synth one-shots ─▶ effects gain ─┼─▶ master ─▶ limiter
```

Samples play at unity gain (adjust on the exhibition laptop). The room tone rises slightly with the threat level and drops for silence and before the impact. If the samples cannot load, a synthesized drone replaces the room tone and sample cues are skipped (the Control Center says so).

## Player view

The room fills the screen in one letterboxed 16:9 box (never cropped, so the near pane stays visible). There is a small timer top-left, a tracking-lost prompt and position hints only when needed, and a small milestone caption. AI state, threat, live standing and a room view moved to the AI Control Center ("Live run"). The camera video stays in the page but is invisible, because browsers pause a video element that is removed from the document. The countdown waits until the room, both poses and the sounds are loaded.

**Use the Control Center in the same tab as the game.** A second browser tab runs a separate copy and cannot see the run. Mirroring to a second screen is planned with Admin Mode.

## Reduced effects

Close contact becomes the listening pose with a softer breath, with no impact sound and no jolt. The breath sighting is softer. The OS "reduce motion" setting also removes the jolt.

## Testing

- `tests/horrorAgent.test.ts`: scene persistence, lamp toggle, mist, no snap-back, termination during a cue (sound stopped, pending breath never plays, room cleared, no timers left), reduced variant, preview restores the room, sample lengths match the files, no flash cues.
- `tests/knowledgeAgent.test.ts`: each new rule, plus a `why()` explanation.
- `tests/directorModel.test.ts`: pane occupancy, once-only contact, no-snap rounds, settle rounds, presence, quiet reward, cross-attempt penalty.
- `tests/directorAgent.test.ts`: the integration test now checks that total pressure (events plus presence) rises over the run.
- Headless Chrome walkthrough: empty room, lamp dip, listening plus mist, contact, tracking-lost prompt, Control Center room view; the samples decoded in Chrome (`audio.status = ready`).

## First playtest (from the brief)

- [ ] Several short attempts on the exhibition laptop with the real blink detector.
- [ ] Can people find the far door and the near eye at normal brightness?
- [ ] Listen on laptop speakers and on headphones; adjust sample gain if needed.
- [ ] Compare the Director's event history between runs (Control Center), including at least one quiet outcome.
- [ ] End a run during a cue: its sound and pending follow-ups must stop at once.

## Honest limits

- The pacing numbers (presence, quiet, ε, settle times) are design choices tuned in simulation, where every player looks "steady". Real players' strain will vary the Director's choices; check them in the playtest.
- The demo MP4 mentioned in the brief was not in the kit, so the mix was judged from the files, not the demo.
- The Hollow usually appears around 15–20 s for a steady player. If runs should more often keep the glass empty, raise the sightings' threat gate.
