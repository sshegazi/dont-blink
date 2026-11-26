# Horror design: the corridor feed (horror overhaul)

The layout, screens, controls, colours and flow of DON'T BLINK are unchanged. Only what happens **inside the horror window** (where the eye, and later the gate, used to be) and the full-screen scares were replaced.

The horror window is now a live 3D **night-vision security-camera feed** of a corridor on sublevel 3 of the facility: grimy tiles, side doors left ajar, fluorescent tubes (one dead), a doorway into darkness at the far end. A timestamp that always reads the middle of the night, REC, CAM 01. It is rendered with three.js at low resolution and pushed through a camera shader (green phosphor, grain that grows in the dark, scanlines, barrel distortion, tape tearing). The green is the game's own acid-green identity.

Phase 8.6 (the gate) and 8.5 (the glass room) were replaced. Their engine work stays: persistent scene state, quiet after loud moments, scene-aware search, the flash limiter, reduced effects.

## Studying the reference videos

All 14 linked videos were opened and watched in a real browser (frames sampled into contact sheets; transcripts read for the two talks). None was inaccessible. What was taken from them (qualities and structure only; nothing copied):

| Video | Taken |
|---|---|
| 84Vkg98iie4 (marked important) | The whole look: night-vision green, a long slow walk where nothing happens, then a pale face with black eyes and a scream. Became the feed, the Face and the scream timing. |
| qoF8PxDMfMQ "hide&seek.mov" (important) | Camcorder realism, dark doorways you are not sure about, hard cut to static. Became the feed blackouts with static between Watcher steps. |
| Zt2leu-IEEA (important) | A static camera on a hallway for 45 s, and a shape that may have shifted. Became the core of the Watcher: it never walks, it is just closer. |
| U8wunPLAVgM "Behind The Door" | A pale mannequin-thin figure posed at the end of a corridor. The Watcher's silhouette and placement. |
| JQsw6XQMECs "The Pink Hallway" | A crouched thin figure that slowly unfolds and stands. The `unfold` event. |
| qtf-Jthf_WY "recreation of a dream" | "low light", the exposure creeping up until a face is already right there. The `face_reveal` event. |
| -qft-ectsgk "SHIFT" | Grey security cameras cycling. The `cam_cut` event: camera 2 shows what is right above camera 1. |
| l7OT0zV_Pd8, EdHtKSmnWCo | Endless institutional corridors, dim bulbs, liminal emptiness. The corridor itself. |
| qsJkFb7UW_g, oo8tfJ2jz_Y | Fake-outs and screamers: a build-up that pays off with nothing, then later with everything. The `false_alarm` event. |
| uUA2jf-zJ0I | Warm home-video texture; used only for the tape grain and timestamp. |
| JVTWbRMHYeY, ZvxrT5CnJfc (talks) | Suggest before showing; escalate from hearing to distant glimpses to confrontation; make the monster complement the gameplay; readable silhouettes; the mundane made wrong; sudden silence; one consistent visual style; foreshadow then pay off; restrict information. |

The student's reference images (Resident Evil, Silent Hill and similar) were used the same way: elongated limbs, wrong joints, hidden or wrong faces. No copyrighted creature was reproduced.

## The three creatures

- **The Watcher.** A pale, 2.4 m figure in a long stained gown, arms hanging past its knees, a human face smoothed chalk-white like a mannequin. It never walks. After a tape glitch it is simply standing at the far end; after each blackout it is closer (far end, halfway, close, at the camera). **It also moves when the player's eyes start to close** (a near-blink from the Vision Agent): the monster is tied to the one rule of the game.
- **The crawler.** A long body on six jointed limbs, wearing a grey human face upside down with the jaw hanging open. It comes along the far ceiling, lets go, lands, and rushes the camera on the floor; then its face fills the screen. On camera 2 it is clinging to the ceiling right above camera 1, and at the end it turns its head.
- **The Face.** A real head scan (CC BY 3.0, see Credits in the README) made wrong in the shader: black pits for eyes and a jaw that keeps opening further than a jaw can. It is only ever seen in the LOW LIGHT reveal, already in front of the lens.

All three are built at start-up from geometry and one head scan; the corridor textures are drawn on canvases. Nothing is downloaded at run time.

## Events

| Family | Events | What happens |
|---|---|---|
| ambient | silence, whisper, footsteps, breathing, darken, false_alarm, distorted_voice | Sound and darkness only. Footsteps come closer and stop. The false alarm builds to a climax and cuts to silence: nothing comes. `darken` persists. |
| watcher | watcher_appears, watcher_step, unfold | Glitch: someone at the end of the hall. Blackout: it is closer. Something crouched at the end stands up, joint by joint, too tall. |
| feed | cam_cut, flicker | CAM 02 shows the crawler above camera 1. The lights die and buzz and flash 3 times; something stands in the corridor as a black shape. |
| scare | crawler_rush, face_reveal | The crawler rushes and drops into the lens (full screen, screech, impact). LOW LIGHT, the image slowly gains up, the Face is already there; its mouth opens with a scream (full screen). |
| climax | the_approach | Darkness. Each flash, the Watcher is closer. Then it is in the lens, jaw open, scream, blackout. Once per run. |

The biggest scares break out of the window and fill the screen for a moment, then the game screen returns exactly as it was.

## Jumpscares (audio overhaul)

From two more references (an indie short where a grinning figure stands still in a doorway, then fills the screen smeared and tinted; a scrapped FNAF prototype whose scare is a garish, posterized face held for about 3 s): each jumpscare is now **a whisper beside you, complete silence, then the stinger and the picture on the same millisecond**, and the picture **holds for about 2 s** with the colour breaking from calm green into posterized blood red and sickly yellow, smeared sideways, stuttering, slowly pushing in. Then a blackout into abrupt silence. The crawler is 4.2 s long, the face 6.6 s, the approach 6.2 s; scare cooldowns are 32 s. Sound design: `docs/audio-design.md`.

## Jumpscare imagery (second reference pass)

Studied from the user's references (Spencer Lackey's shorts and a classic "jumpscare sound" clip). We took qualities, never
copies; every face is our own CC-licensed head scan, distorted in the shader plus two painted overlays.

- **The grin.** A crescent mouth far wider than a human mouth, corners curling up toward the cheeks, with two rows of needle
  teeth (`GRIN_TEXTURE` in `creatures.ts`, driven by `uGrin`). Every creature wears it at its scare: the Watcher at the lunge,
  the crawler (upside down, so it reads as a wrong frown), the low-light face as it screams.
- **The eyes.** Large black almonds with one pin-point glint, set too far apart (`uSpread`). The glint makes it look at you.
- **The head tilt.** At the hit the head rolls 20 degrees, as in the reference stares.
- **The figure you might not see.** During the darken event a pale figure clings head-down high on the left wall (the
  camera hangs on the right, so it sees that wall face-on), head turned to stare into the lens. It is never announced.
- **Landmarks** were measured on the mesh profile (lip gap y = -0.0075, eyes (±0.021, 0.05) in the normalised head); the
  earlier guesses put the eye pits on the cheeks and the jaw drop under the chin.
- **Sound.** Each stinger gains a synthesised tonal shriek shaped like the reference measurement: two tones about a major
  third apart near 1 kHz that beat, instant attack, ~1.3 s hold, ~2.5 s decay, pitch sagging as it dies (`shriek()` in
  `scripts/build-sfx.py`). Measured: tonal peaks at 1021 / 978 / 1147 Hz in the three stingers.

## Jumpscare redesign (after the first playtests)

Two recorded playtests showed the old hit failing: a red and cream posterized still held for ~2 s (the faces flattened
into blobs, "a bald man in sunglasses"), a stinger only ~9 dB over the bed with no attack, and the same crawler five
times in one run. What changed:

- **Motion, not a still.** Every scare ends with the same shape (`hit()` in `horrorLibrary.ts`): silence, a 380 ms
  RUSH as the creature comes at the lens (dropped frames, accelerating), the HIT on the frame it fills the screen,
  a ~0.6 s hold at lens distance with the camera shaking, then a hard cut to black and silence.
- **Full detail.** No posterizing: the night-vision picture stays, with crushed blacks and blown highlights so the
  black eyes, the needle-tooth grin and the pale skin read. One red frame lands on the hit (only while a flash the
  limiter allowed is lit), which also works as a reflex-blink trigger.
- **Takes.** The crawler has three (ceiling, floor, wall: its face arrives upside down, upright or on its side), the
  face two (there all along, or an empty dark that it comes into from the side). The agent picks at random and
  never repeats the last take; rule SCARE-ROTATION also keeps either of the last two scares from coming next.
- **Overtime** (past `pacing.overtimeMs`, 90 s): the light surges (harsh white, 3 flashes in 1.4 s) and the
  Watcher's return become available, and a scare is due after 7 s instead of 11 s. Simulated over 16 seeded
  three-minute runs: the creatures take turns, and there is a scare about every 12 s in overtime.
- **Preview.** `scripts/render-preview.py` renders a video of every take with its real sound, in sync, from the
  real Horror Agent and the real 3D feed.

## Scares with no tell, the camera cuts, and the radiant pulse (added on top)

Playtest note: every scare had the same tell (a whisper, dead silence, then the rush), so players learned it. Added,
keeping everything above:

- **`ambush`** (three takes): no whisper and no silence first. It is simply at the lens; or the lights fail and flash
  once on an empty corridor, and on the second flash it is there; or it is inside a tape tear. Instant stingers
  (`sting_ambush*`, the hit on sample 0). Since the plain `silence` event is a fake-out, silence no longer predicts.
- **`cam_ambush`** (two takes): the feed cuts to CAM 02 and the crawler is already hanging in front of that camera
  (seen for 0.38 s before it screams); or CAM 02 shows the corridor empty and the cut back to CAM 01 finds the face
  at the lens. The engine stages ambush creatures at whichever camera is on screen.
- **The radiant pulse** (`radiance`): the whole screen, not just the feed, blazes with a radial glow and fades in
  ~0.3 s. It only shows while a flash the limiter allowed is lit, so the light surges pulse (never strobe). It lands on
  every ambush hit and every surge flash: bright light pulls a reflex blink.
- **Shorter runs: fear before fatigue.** Overtime now starts at 60 s (scare due after 6 s); CLIMAX-FIRST brings the
  approach before any other scare once the threat is CRITICAL. Simulated (16 seeds, 3 min): first scare at a median
  20 s, the climax in every run at 32-50 s, 3 scares in the first minute, ~10 more in the next two, and all six scares
  in rotation (crawler 34, face 45, camera cut 33, ambush 31, the return 58).

## Missed blinks on a busy laptop (playtest, 5:19 without a blink)

A playtest run lasted 5 min 19 s with no blink confirmed. The webcam panel read 10-18 fps for the whole run (it was
19 fps in an earlier test): the face tracker shares the main thread with the 3D feed. At 10-18 fps a ~100-150 ms
blink is ONE camera frame, and the detector needed two. Fixes: when frames arrive more than 50 ms apart
(`SLOW_FRAME_MS`), one closed frame confirms; the 3D feed is capped at ~30 fps and a 1280 px drawing buffer; the
radiant overlay leaves the page while it is dark (an idle full-screen layer still costs the compositor).

## Three faces, not one (and the widening grin)

All three creatures were the same head scan, so a player could see one bald man with three expressions. The scan
is now bent into three faces in the shader (`FaceKind` in `creatures.ts`):
- **Watcher, `mannequin`:** shaved onto a smooth mask (no nose, no lips), eyes closed under smooth lids, a seam for
  a mouth that grows as it comes closer. At the lunge the seam splits into the needle grin and the eyes open to
  blank black holes. Chalky, matte.
- **Crawler, `crawler`:** skull stretched long, head narrowed, cheeks sunk, the nose shaved off, empty dents for
  eyes, the jaw unhinging sideways. Wet, mottled grey.
- **The face, `human`:** keeps the real skin texture: almost a person, which is the scare.

While a creature fills the screen its smile keeps stretching (to 1.65x, wider than the face) and the jaw keeps
dropping; the hold and the scream behind it are now ~1 s after the hit (stingers 1.05-1.5 s, still a hard cut).
A bug fixed on the way: the grin and eye overlays toggled `.visible` inside `onBeforeRender`, which three.js never
calls for an invisible object, so a face that started without a grin could never show one.

## The mouth cuts open, the staring eyes, and the standoff

- **The mouth cuts open** (`uOpen`): at the hit the grin starts as a thin slit and tears outward from the middle
  over ~220 ms, teeth showing, then keeps widening (above).
- **Big eyes** for the face in the dark: huge pale, bloodshot eyes with pinprick pupils, painted on the skin in the
  shader (flat overlays were half hidden by the brow). The Watcher keeps blank black holes; the crawler has none.
- **`standoff`** (a new scare): the Watcher is suddenly a metre from the lens, leaning in, blank, its head tilting
  as if the camera puzzles it, breathing. Then the crawler drops from the ceiling onto its head and drags it away
  down the corridor (a crunch and a snarl), and turns to the lens and screams. The Watcher is gone afterwards.

## Old structure kept, new scares added on top (user: "dont remove them just add")

The additions had crowded the original run out: the Watcher stood in the corridor ~72% of a run instead of ~90%,
stepped closer half as often, and the face scare, distorted voice and CAM 02 cut nearly disappeared. Restored:
the Watcher's own face (`FaceKind` 'watcher': the chalk-white human face, smiling wider each step), the face
scare's full 3.6 s build-up, the Watcher stays through the standoff (dragged off, it is back at the far end) and
keeps stepping in overtime, `watcher_step` every 9 s at most. The new scares rank below the classics (lower
strain, longer cooldowns, from DANGER) so they fill the gaps between them. Simulated (16 seeds, 3 min): the first
45 s play exactly like the original (footsteps, flicker, the Watcher appears, steps closer, crawler, distorted
voice, the approach), the Watcher is in the corridor ~87% of the run, and every scare old and new appears.

## More cameras: the rest of the facility

From the references (the SHIFT security-camera cycling, the endless institutional corridors, "The Pink Hallway",
the mundane made wrong), three more places, each with its own grey security camera (`locations.ts`):
- **CAM 03, STAIRWELL B:** a concrete flight going down into the dark, pale worn step edges, a doorway into black on
  the landing. Something stands at the bottom, looking up.
- **CAM 04, INTAKE:** rows of joined plastic chairs, a desk. Someone stands in the corner facing the wall... and on
  the next cut has turned around and come closer.
- **CAM 05, WEST WING:** a long faded-pink carpeted hallway of identical doors. Something far down it; later, much
  closer.

`cam_tour` (three takes) cuts through two or three of them (~1.3 s each, static between) and back to CAM 01, where
the Watcher has come one step closer while you looked away. `cam_ambush` gained a take on CAM 03: the face is
already at that lens. The rooms add no per-frame lighting cost: one dim room light moves into whichever room is on
screen, and the camera's own infrared lamp. Simulated: the tour about 3 times in 3 minutes.

## Exhibition pacing

The game is for a booth: fast-ish, fun, unforgettable, without boring a visitor or overwhelming them at the start. Threat tiers now start at 6 s (UNEASY), 16 s (DANGER) and 35 s (CRITICAL); the Director decides every 3 s; and a Knowledge Base rule (SCARE-DUE) makes sure a jumpscare comes at least every 11 s once past CALM (teasers step aside; the Director still chooses between the scares, the Watcher and waiting). Measured over 16 simulated runs: footsteps behind you at 2 s, the Watcher at 8-17 s, the **first jumpscare at 17-26 s**, the **climax at 35-71 s in 16 of 16 runs** (most at 35-44 s), and **3 jumpscares in the first minute of every run**.

## Rules (Knowledge Base)

SETTLING, WATCHER-ALREADY-HERE (it cannot appear twice), WATCHER-ABSENT (no step before it appears), WATCHER-AT-LIMIT (no closer than distance 3 outside the climax), CLIMAX-NEEDS-WATCHER (the approach is the payoff: only after the Watcher came at least halfway), CLIMAX-SPENT (once per run), CLIMAX-NEEDS-TRACKING (10 s of stable tracking).

## Director (Minimax) model

The search state includes the Watcher's distance, a dread level, whether the climax is spent, and the settle time. A Watcher in the corridor presses on the player every round, more the closer it is (presence 0.05 / 0.08 / 0.11). A jumpscare leaves lasting dread (0.06 per round) and the approach more (0.09). Both are design assumptions, like every number in the model.

Measured by simulating 12 two-minute runs through the real Knowledge, Director, Coordinator and Horror agents (fake time, seeds 1-12):

- the approach happened in **12 of 12** runs, between 59 s and 99 s, always after the Watcher appeared (23-39 s) and stepped closer;
- the crawler happened in 10 runs, the face reveal in 9;
- 152 of 360 decisions were deliberate waits.

The first version of this event set failed that simulation (no scares and no climax in any run: long events forced two rounds of quiet in the 3-round lookahead and the approach removed the Watcher's pressure). The dread term, the payoff rule and shorter settle times after the two long scares fixed it.

## Safety

- Brightness only jumps on a `flash` cue, and every flash goes through the Horror Agent's limiter (max 3 per second, adjustable down in Admin Mode). Lights never strobe; the dying tube sags slowly. Tape tearing shifts rows sideways but never brightens.
- Reduced effects: no flashes, no full-screen breakouts, no camera shake, quieter screams, softer motion. Checked in the live flow: 0 flashes and 0 breakouts.
- Without WebGL the window shows NO SIGNAL and the game still works (tested).
- While tracking is lost the screen-wide darkness lifts so the player can read the prompt.

## How it was checked

- Unit and integration tests (358 for the whole project after merging Phase 10): event library timing, flash limits, the scene, the near-blink creep (cooldown, never during an event, never past 3), rules, the model, the full agent loop.
- Every scare rendered as an exact frozen frame in headless Chrome (WebGL through SwiftShader) via a development-only `debugShow` hook, and checked by eye.
- The live, agent-driven flow in the same browser: all three big scares break out to full screen and return; 6 flashes, none over the limit; no page errors.
- Not yet checked: a real GPU, a real webcam with the new feed, real speakers in the exhibition room, and how frightening it is to a person. That needs a playtest.

## Screenshots

Rendered in headless Chrome (frozen frames): `docs/screenshots/` (the Watcher close, CAM 02 with the crawler, LOW LIGHT, the crawler scare, the face scare, the approach).
