# Audio design: layered, spatial, contrast-driven

The game layout is unchanged. This is the sound system behind the corridor feed, and the jumpscares it drives.

## Layers (all running together)

| Layer | What | Driven by |
|---|---|---|
| Bed | Low drone, mains hum with harmonics, crackling fluorescent tubes | Always on during a run; louder with the threat tier and tension |
| Ambience | Random environmental sounds between encounters: distant metal, doors slamming far away, groaning pipes, creaks, buzzing tubes, thunder now and then | `AmbienceDirector` (Horror Agent), seeded randomness, never the same sound twice in a row, per-sound cooldowns, denser as the threat rises |
| Psychological | Almost inaudible whispers and breathing **behind** the player, reversed voices, a radio, distant children laughing | Same director, unlocked as the run gets more dangerous |
| Creature | While the Watcher stands in the corridor: throat clicking and wet breathing, bones cracking, growling, all coming **from where it stands** (and closer as it comes closer); a sudden inhale **right beside** the player at DANGER | Same director, plus the encounter scripts |
| Heartbeat | Faint at rest (56 bpm), faster and louder with tension (up to 140 bpm); jumps on a near-blink | `setTension()`: threat tier + Watcher distance + darkness + near-blink jump + climax |
| Final moments | Reversed, distorted voices and grinding industrial noise, fading in near the top of the tension | `setTension()` above 0.7 |
| Silence | Sudden complete silence: everything except the jumpscare stinger cuts out in 12 ms | `silence` cues in the encounter scripts |
| Stingers | The jumpscare sound: bypasses the silence, ducks everything else while it plays | Encounter scripts, on the same millisecond as the visual |

## The encounter table (as asked)

| Moment | Sound |
|---|---|
| Nothing is happening | The bed, and every so often barely audible breathing or whispering behind you |
| Creature approaching | Heavy, irregular footsteps travelling from down the corridor toward you (the 3D source moves) |
| Creature watching | Quiet throat clicking and wet breathing from where it stands |
| Creature suddenly appears | Violent distorted scream + metal + deep bass hit (pre-mixed stinger, transient at sample 0) |
| Creature disappears | Abrupt silence, then the world creeps back over 0.6 s |
| Player under pressure | Heartbeat faster and louder |
| Before a jumpscare | A faint whisper beside you, then complete silence (0.35-0.5 s) |
| Final moments | Distorted voices and industrial noise layered in, everything louder |

## What the research changed

- **Roughness.** Screams flutter in loudness 30-150 times a second; speech only 4-5 times. That flutter ("roughness") is what activates the amygdala, and alarms copy it (Arnal et al., *Current Biology*, 2015). The three stingers and the deep growl now carry a wandering 45-95 Hz flutter (`rough()` in `scripts/build-sfx.py`).
- **Nonlinearity.** Film scores use broken, noisy, distorted sounds that mimic animal distress calls (Blumstein et al., *Biology Letters*, 2010). The stingers and creature sounds are saturated and layered with pitched-down doubles.
- **Small speakers.** Laptop and small booth speakers reproduce almost nothing below about 60-150 Hz, so the heartbeat (34-62 Hz) and the bass under every stinger could vanish. The engine now adds psychoacoustic bass ("missing fundamental"): the low band is bent into harmonics at 150-650 Hz and mixed back, and the heartbeat has an audible 190 Hz thump. Measured through a simulated laptop speaker (nothing below 150 Hz): the last 20 s of a run went from -26.6 dB to -21.1 dB (the heart and the drone are heard), and each stinger still lands 11-14 dB above the build-up before it, right after true silence.

## Spatial audio

Every one-shot can be placed around the listener (who faces the screen; +z is behind them) with an HRTF `PannerNode` and inverse-distance roll-off, plus a lowpass that dulls far sounds the way air does. Sounds can move: footsteps travel from far to near, the crawler's scuttle travels from the far end to above you. Browsers without `PannerNode` fall back to stereo panning. HRTF is most convincing on headphones; on speakers left/right and distance still read.

## Mixing rules (how they are enforced)

- **No clipping:** every clip is loudness-levelled offline (pyloudnorm, true-peak ceiling) and a limiter sits at the very end as a safety net. Measured: 0 clipped samples in every render.
- **Contrast, not volume:** the stinger lands in true silence. Measured in offline renders of the real engine:

| Encounter | Bed before | Silence just before | Stinger hit | Hit above the bed |
|---|---|---|---|---|
| Crawler | -23 dB | -120 dB (digital silence) | -6 dB | +17 dB |
| Face (LOW LIGHT) | -30 dB | -120 dB | -7 dB | +23 dB |
| The approach (climax) | -21 dB | -109 dB | -6 dB | +15 dB |

- **Hit, then tail:** stingers are mastered to decay after the first second (-6 dB/s), not to stay at maximum.
- **Not too many at once:** at most 8 one-shot voices; the oldest fades out. Incidental sounds never play during an encounter and are hushed when one starts.
- **Nothing runs on:** a cue's sound is cut (with a 0.12 s fade) when its time is up; tracking loss and the end of the run stop everything; the stinger is cut at the blackout.
- **Reduced effects:** stingers at about a third of the level, no colour break, no flashes.

## Sources and licence

26 recordings from Freesound, **all CC0 (public domain)**, credited in `scripts/sfx-sources/CREDITS.md`. `scripts/build-sfx.py` turns them into the 26 game clips in `public/assets/dont-blink/audio/sfx/`: trimmed to the onset, pitched, filtered, reversed, run through a room reverb, distorted, and layered. The creature sounds and all three stingers are original combinations (for example, the face stinger is a demonic scream doubled an octave-ish lower, a door smash and a sub-bass hit). Pixabay, Mixkit and Zapsplat were not reachable from the build environment; Freesound's CC0 filter covered every category. Heartbeat, clicking, hum, wind, footsteps, risers and static are synthesized in the browser.

## How it was tested

- Unit tests (`tests/ambience.test.ts`, `tests/horrorAgent.test.ts`): variety and no repeats, thunder spacing, density by threat, creature sounds only while the Watcher is present and placed down the corridor, silence during encounters, stop on tracking loss and end of run, same sequence for the same seed, tension rising and jumping, every jumpscare (every take) = silence that ends exactly on the stinger and the rush, the hit flash 380 ms later, black and silence afterwards; the no-warning ambushes have no silence before them (see "Stingers, second version" below).
- Offline renders: `scripts/render-audio.py` runs the real `WebAudioEngine` and the real `HorrorAgent` in headless Chrome (OfflineAudioContext, HRTF), writes WAV/MP3 and measures loudness, peaks and contrast.
- Live game in Chrome: all clips decode (30 of 30), the ambience layer fires, all three scares break out to full screen and return, 6 flashes with none over the limit, no page errors.
- Not checked: real speakers or headphones in the exhibition room, and how it feels to a person. That needs a playtest; master volume is in the top bar and Admin Mode.

## Stingers, second version (after the playtests)

The recorded playtest measured the old crawler stinger at only ~9 dB over the ambience, a flat 2 s wall with no
attack, and the user disliked its sound outright. The stingers are now ~1 s and shaped like the picture
(`stinger()` in `scripts/build-sfx.py`): a 0.38 s rush (accelerating insect clicking for the crawler, a sharp
inhale for the face, a rising whoosh for the Watcher), the hit exactly 0.38 s in (impact transient, deep sub,
snap, the scream), held ~0.6 s, then a 60 ms cut. A look-ahead limiter packs them: the hit sits at -8 to -10 dBFS
RMS against a rush of -19 to -27. Seven stingers: three for the crawler, two for the face, the approach and the
Watcher's return. The old crawler sound (the monster screech) is gone.
