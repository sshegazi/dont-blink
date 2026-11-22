# Horror design: the gate (Phase 8.6)

The player stares at a rusted iron gate in the centre of the arena (where the eye used to be), inside the ruined neon city. Behind the bars there is darkness, mist and a dying green light far down a facility corridor. The Director builds dread with atmosphere, then the gate, then the lights, then scares, and once per run the climax: **the gate bursts open, something crawls out fast and leaps at the screen.**

Phase 8.5 (a photoreal glass-window room) was tried and rejected in favour of the earlier look. Its engine improvements were kept: persistent scene state, quiet after loud moments, scene-aware search, and the hidden camera fix.

## Visual approach

- **Silhouettes in the dark** for things behind the bars: a tall starved figure with its head hanging at chest height and arms reaching the ground; pale uneven eyes; a figure seen as a black shape when the lights flash behind it. They are original drawings in code, with a wet rim light so the wrong anatomy reads in darkness.
- **Photoreal art for anything that comes at the player** (the face at the bars, the crawler, the leap). It is cropped and graded from the Glass encounter kit, which was made for this project: `public/assets/dont-blink/monsters/`. Drawn shapes look like cartoons up close; real texture does not.
- Reference images supplied by the student (Resident Evil, Silent Hill and similar) were used for qualities only: elongated limbs, wrong joints, hidden faces, wet skin, darkness. Copyrighted creatures were not reproduced.

## Events

| Family | Events | What happens |
|---|---|---|
| ambient | wind, whisper, silence, darken, distorted voice | Sound and darkness only. `darken` leaves the screen darker (persists) |
| shadow | shadow_pass, breathing, eyes | Something moves, breathes or watches behind the bars |
| gate | gate_rattle, gate_creak | The gate shakes (latch, chain, impact), or creaks open and stays ajar |
| lights | flicker | The lights die and buzz, then flash 3 times; a tall figure stands behind the gate as a black shape |
| scare | face_flash | Blackout, then a face is right there at the bars with a screech |
| climax | the_crawl | Silence, darkness, the latch, the gate bursts open, it crawls out in jerky lunges, leaps with a scream, blackout. Once per run, from DANGER (40 s) |

## Rules (Knowledge Base)

SETTLING (quiet after each event), GATE-AJAR (no creak while ajar), GATE-ALREADY-OPEN (no rattle or creak after the gate is open), CLIMAX-SPENT (once per run), CLIMAX-NEEDS-TRACKING (10 s of stable tracking first).

## Director (Minimax) model

The search state includes the gate (closed, ajar or open), whether the climax is spent, and the settle time. An ajar or open gate adds pressure every round (presence), waiting right after an event is rewarded, and a participant who had the climax on their previous attempt gets a penalty on it (held in memory only, never stored). Simulation over 12 seeds: the crawl happens in every 2-minute run, between 43 and 71 s, with different build-ups each time and about 12 waits out of 30 decisions.

## Sound

- Drone bed (synthesized) that rises with the threat level.
- Recorded samples for the gate's metal and the breathing: latch, impact, breath, scrape (`public/assets/dont-blink/audio`).
- Synthesized: wind (wandering howl, gusts), whispers, distorted voice, creak (stick-slip), chain clank, electrical buzz with zaps, scuttling claws that speed up, low growl, the **screech** and the **scream** (distorted saw voices through vocal formants, ring-modulated, with a shriek contour and a sub hit).
- Measured in Chrome (offline render, RMS): scream and screech about −14 dB (the loudest); creak and scuttle about −17 dB; buzz and clank −21 to −25 dB; atmosphere −22 to −28 dB. A hard limiter caps every peak.

## Safety (unchanged rules)

- Flashes at most 3 per second (flicker: 0.6, 1.15, 2.1 s; crawl: 1.15, 1.9, 2.5 s; never more than 2 in any second), counted globally.
- Reduced effects: no flashes, no impact sounds, quieter screams, soft crawl and leap (fade instead of lunge), gentle rattle. The OS "reduce motion" setting also applies.
- While tracking is lost the darkness lifts so the prompt is readable, and events are cancelled.
- A blink ends the run instantly; every pending cue and sound is cancelled and the gate and light reset.

## Honest limits

- Scariness has not been tested with people yet. The first playtest decides whether the timing and loudness work.
- The scream is synthesized. A recorded scream would be stronger; one can replace it as a sample with no code changes beyond the library entry.
- The crawler is a still image animated with jerky motion, not an animated character.
