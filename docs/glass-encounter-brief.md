# Don't Blink | Through the Glass

A 15-second encounter study for the active survival screen. The ZIP contains three ways to play the same room. In one run the latch can sound and the glass stays empty. In another the Hollow can already be listening. A rare, high-threat version brings its weight against the glass beside the player. The MP4 demonstrates that last option.

## Art and sound

Files are under `public/assets/dont-blink/glass/`. All artwork and sounds were made for this study. The sound effects are original synthesis. Every image is a 1600 × 900 WebP. The four overlays have a true alpha channel and the same canvas and origin as the base, so the door, cart and glass frame stay in place. Display all layers in a single 16:9 container with the same crop. Keep the near pane visible on narrower screens, or letterbox the scene. Preload the room and both poses before starting the timer.

| File | Use in the scene |
| --- | --- |
| `art/room.webp` | The empty corridor. It stays mounted through each encounter. |
| `art/hollow-listening.webp` | The quiet pose. A cheek rests against the mesh and a single eye looks out. |
| `art/hollow-contact.webp` | The close reveal. The folded side of the face and the wrist press into the pane. Only one pose needs to be visible. |
| `art/lamp-dip.webp` | A localized dimming layer aligned with the amber lamp over the far door. Raise its opacity with a relay action. |
| `art/pane-mist.webp` | A faint breath mark on the near glass. Fade it in with the exhale. It can linger after an encounter. |
| `audio/room-tone.wav` | 18-second seamless stereo room tone. This is the only loop. |
| `audio/caster-settles.wav` | An uneven wheel winding down on the left, ending with the bracket taking its weight. |
| `audio/far-latch.wav` | A small double action down the corridor. It can end an encounter on its own. |
| `audio/glass-contact.wav` | One damped impact on the right, with a short gasket rattle. Reserve for a close encounter. |
| `audio/breath-through-glass.wav` | Two unequal, muffled air releases on the right. Can accompany the quiet pose without an impact. |

The WAVs are 48 kHz, 16-bit stereo. Direction and short room reflections are baked in. Route the room bed to the ambience gain and the one-shots to the effects gain, both through the existing master. Start with unity asset gain and adjust on the exhibition laptop.

## What Claude should inspect

Use the existing event names and trace one real Director decision to the Horror Agent before proposing changes. This study is based on the gameplay recording and production bible. The game repository was not part of the review. The names below describe creative options. Map them to verified event IDs, cooldowns, utility and run state after the audit.

| Eligible choice | What the player experiences | What the Director should remember |
| --- | --- | --- |
| Wait | The room continues; a short run may end here. | A valid choice even when other cooldowns have expired. |
| Distant disturbance | A caster or latch sounds. Optionally dim the far practical. The window can stay empty for the whole run. | Which source played and the current lamp state. |
| Quiet sighting | The listening pose appears at the near window. It can stay silent or have one breath. | The pane is occupied. Suppress immediate alternation between poses. |
| Close contact | When threat and tracking state permit, show the contact pose on one impact. The subject remains in the pane until a deliberate later state change or the end of the run. | Spend the close scare for this run and penalize that family on the next attempt. |

Have Minimax score the eligible choices using actual state and recent history. After any loud cue, allow enough quiet for the room to settle. Permit a soft event without a follow-up and a close encounter without a preceding latch. Keep at most one foreground encounter playing. A confirmed blink ends the run immediately. Tracking loss follows the existing tracking-loss handling. Cancel pending cues, stop active sounds and clear overlays on termination. Reduced intensity can use the listening pose or audio-only variation with a softened breath and no sudden impact.

For the player view, give the room the screen. Keep the timer small in the upper-left and show actionable tracking feedback when needed. The larger webcam feed belongs in calibration; detailed AI state, threat values and phase navigation belong with the professor's controls.

## Preview timing

The example is one authored take for judging the look and mix. These times are relative to the demo and are not Director triggers. In the video, the caster begins at 1.85 s, the far latch at 4.67 s and the fan recedes around 6 s. The pane takes the impact at 8.58 s. The breath follows at 9.02 s and the subject stays visible through the end.

## First playtest

Run several short attempts on the exhibition laptop with the actual blink detector enabled. Check that someone can find the far door and the near eye at normal brightness. Listen on both laptop speakers and headphones. Compare the Director's event history between runs, including at least one quiet outcome. Verify that ending the run during a cue immediately clears its sound and its pending follow-ups.
