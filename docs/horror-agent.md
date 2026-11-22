# Horror Agent: execution and safety (Phase 6)

Course topics: **intelligent agents (PEAS), multi-agent coordination, separation of deciding and acting**.
The Game Director (Phase 5) *proposes* an event, the Orchestrator approves it (Phase 7, see orchestrator.md), and the Horror Agent *executes* it. Neither imports the other: they meet only on the event bus.

## PEAS

| | |
|---|---|
| **Performance** | Plays the chosen event exactly as scripted and on time; never more than 3 flashes per second; nothing plays while tracking is lost or after the run ends |
| **Environment** | The game screen, the speakers, the event bus |
| **Actuators** | Visual cues (drawn by `HorrorLayer`), synthesized sounds, the background drone level, `HORROR_EVENT_STARTED` / `HORROR_EVENT_COMPLETED` |
| **Sensors** | `HORROR_EVENT_SELECTED`, `PHASE_CHANGED`, `THREAT_LEVEL_CHANGED`, `TRACKING_LOST`, `FACE_DETECTED`, the reduce-effects option |

## Events are data

- `src/ai/kb/eventFrames.ts`: what an event *is* (category, intensity, strain, duration, cooldown, minimum threat). Shared with the Knowledge Base and Director.
- `src/agents/horror/horrorLibrary.ts`: how an event *plays*: a script of timed cues (`audio`, `scene`, `ambient`, `visual`), with an optional gentler script for reduced effects.
- **Phase 10 update:** the event set is now the corridor camera feed with three creatures (see `horror-design.md`); the Phase 6 and 8.6 events described elsewhere in this file were replaced. The agent also moves the Watcher one step closer on a near-blink (EYES_CLOSED_CANDIDATE), at most every 6 s, never during an event, never past distance 3. The agent also owns the persistent scene state (the gate and the darkness).
- Adding an event = one frame + one script. Tests check that every frame has a script and that every cue ends inside the frame's duration, so what the Director reasons about matches what the player experiences.

## Safety rules (the agent does not trust the selector blindly)

| Rule | How |
|---|---|
| One event at a time | A selection while another event plays is rejected and logged |
| Cooldowns | Rechecked on survival time; the KB already forbids this, this is defense in depth |
| Flash limit | Every `flash` cue goes through `FlashLimiter`: a sliding 1 s window, max 3 (config `horror.maxFlashesPerSecond`). The limit is global across events. A denied flash is played as the **soft** version, not skipped |
| Reduce effects | No flashes at all, no shaking or fast motion, quieter jumpscare. Also applied when the OS "reduce motion" setting is on |
| Tracking lost | The running event is cancelled, its sounds stop, the room goes silent, new events are refused until the face is back |
| Run ends (blink / voided) | Everything is cancelled at once; no timers survive into the next screen. A short flatline tone plays on elimination |
| Blink handling | Untouched. The Orchestrator's fast path ends the run; the Horror Agent only reacts to the phase change |

Integration test (`tests/directorAgent.test.ts`): Director + Knowledge Agent + Horror Agent run together for 3 simulated minutes with 5 seeds; the Horror Agent never has to reject a Director choice, i.e. the KB rules and the executor agree.

## Sound

Phase 8.6/10: a synthesized drone bed, recorded samples for metal impacts and the breathing, and synthesized wind, creak, clank, buzz, scuttle, growl, screech and scream (see `horror-design.md`). A compressor at the end of the chain caps the peak, on top of the volume cap in config. Browsers only allow sound after a click or key press; the app unlocks audio on the first one.

## Operator preview

AI Control Center → Horror Agent → **preview** plays any event outside a run so it can be checked by eye and ear. It is disabled during a run and never sent on the bus, so the Knowledge Base and Director never see it.

## Honest limits

- The audio engine is not unit-tested (jsdom has no Web Audio). It is checked by ear with the preview buttons.
- Visuals were checked with headless Chrome screenshots of every event (full and reduced). Real perceived scariness needs testing with people.
- A rejected selection is logged but not reported to the Director, which assumes its choice played. With the KB enforcing the same rules this does not happen in the integration test.
- The faces and figure are original SVG drawings, not photoreal. The planned cinematic restyle can replace them with layered stills without changing the agent.
