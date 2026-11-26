import * as THREE from 'three';

/**
 * The three creatures, built from geometry at start-up (no copyrighted models).
 *
 *  - The WATCHER: a pale, mannequin-thin figure, 2.4 m tall, arms hanging past its knees, a smooth
 *    egg of a head with two black hollows for eyes and a slit mouth. It never walks: it is simply
 *    closer each time you look again.
 *  - The CRAWLER: a long dark body on six jointed limbs, too many joints, a split head. It moves on
 *    the ceiling.
 *  - The FACE: a real 3D head scan (Lee Perry-Smith, CC BY 3.0, see public/assets/dont-blink/models/
 *    head/LICENSE.txt) made wrong in the vertex shader: the eyes are black pits and the jaw keeps
 *    opening further than a jaw can.
 *
 * Design rules from the study (docs/horror-design.md): readable silhouettes, the mundane made
 * wrong, human proportions pushed just past normal.
 */

const capsule = (r: number, len: number, mat: THREE.Material, seg = 6) => new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, seg), mat);

/** A limb from a to b made of one capsule. */
function bone(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material): THREE.Mesh {
  const len = a.distanceTo(b);
  const m = capsule(r, Math.max(0.001, len - 2 * r), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}

export interface Watcher { root: THREE.Group; head: THREE.Group; body: THREE.Group }

/** `skin` lets the same body be drawn pale (the Watcher) or pitch black (a silhouette in the flashes). */
export function buildWatcher(skin: THREE.Material, eyes: THREE.Material, height = 2.4, gown?: THREE.Material): Watcher {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const s = height / 2.4;
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x * s, y * s, z * s);
  // legs: long, thin, knees slightly bent backwards
  for (const side of [-1, 1]) {
    body.add(bone(v(side * 0.09, 0.02, 0), v(side * 0.1, 0.58, 0.05), 0.045 * s, skin));
    body.add(bone(v(side * 0.1, 0.58, 0.05), v(side * 0.1, 1.12, 0), 0.055 * s, skin));
  }
  // pelvis, torso (narrow, a little sunken), shoulders
  const pelvis = capsule(0.09 * s, 0.14 * s, skin); pelvis.rotation.z = Math.PI / 2; pelvis.position.copy(v(0, 1.14, 0)); body.add(pelvis);
  const torso = capsule(0.12 * s, 0.5 * s, skin, 8); torso.position.copy(v(0, 1.5, 0.02)); torso.scale.set(1.15, 1, 0.65); body.add(torso);
  const shoulders = capsule(0.05 * s, 0.26 * s, skin); shoulders.rotation.z = Math.PI / 2; shoulders.position.copy(v(0, 1.86, 0.03)); body.add(shoulders);
  // arms: too long, hanging to below the knee, fingers longer than fingers are
  for (const side of [-1, 1]) {
    const sh = v(side * 0.24, 1.86, 0.03), el = v(side * 0.27, 1.32, 0.06), wr = v(side * 0.25, 0.78, 0.1);
    body.add(bone(sh, el, 0.04 * s, skin));
    body.add(bone(el, wr, 0.035 * s, skin));
    for (let f = 0; f < 4; f++) {
      const base = wr.clone().add(v(side * (f - 1.5) * 0.012, -0.02, 0.01 * f));
      body.add(bone(base, base.clone().add(v(side * (f - 1.5) * 0.02, -0.26 - (f % 2) * 0.05, 0.03)), 0.008 * s, skin));
    }
  }
  // a long, stained gown from the shoulders to below the knees, torn at the hem
  if (gown) {
    const g = new THREE.CylinderGeometry(0.06 * s, 0.27 * s, 1.36 * s, 18, 8, true);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const rnd = (i: number) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < -0.6 * s) pos.setY(i, y - rnd(i) * 0.22 * s);          // ragged hem
      const k = 1 + (rnd(i + 7) - 0.5) * 0.12;                       // creased cloth
      pos.setX(i, pos.getX(i) * k); pos.setZ(i, pos.getZ(i) * k * 0.75);
    }
    g.computeVertexNormals();
    const cloth = new THREE.Mesh(g, gown);
    cloth.position.copy(v(0, 1.2, 0.02));
    body.add(cloth);
  }
  // the neck is a little too long
  body.add(bone(v(0, 1.88, 0.03), v(0, 2.1, 0.06), 0.035 * s, skin));
  // the head: a smooth egg, two black hollows, a slit
  const head = new THREE.Group();
  head.position.copy(v(0, 2.2, 0.07));
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.1 * s, 24, 18), skin);
  skull.scale.set(1, 1.45, 1.1);
  head.add(skull);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026 * s, 12, 8), eyes);
    eye.position.set(side * 0.038 * s, 0.025 * s, 0.092 * s);
    eye.scale.set(1, 1.5, 0.5);
    head.add(eye);
  }
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.05 * s, 0.006 * s, 0.01 * s), eyes);
  mouth.position.set(0, -0.075 * s, 0.1 * s);
  head.add(mouth);
  body.add(head);
  body.rotation.x = 0.06; // leaning in, slightly
  return { root, head, body };
}

export interface Crawler { root: THREE.Group; legs: { upper: THREE.Mesh; lower: THREE.Mesh; side: number; phase: number; z: number }[]; head: THREE.Group; jaw: THREE.Mesh }

/** Six long limbs on a long low body. Built along -Z (head first), feet on y = 0. */
export function buildCrawler(skin: THREE.Material, dark: THREE.Material, teeth: THREE.Material): Crawler {
  const root = new THREE.Group();
  const spine = capsule(0.13, 1.5, skin, 8);
  spine.rotation.x = Math.PI / 2;
  spine.position.set(0, 0.55, 0);
  spine.scale.set(1.2, 1, 0.8);
  root.add(spine);
  // ribs showing through
  for (let i = 0; i < 7; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.012, 4, 12, Math.PI), skin);
    rib.position.set(0, 0.56, -0.6 + i * 0.17);
    rib.rotation.set(0, 0, 0);
    root.add(rib);
  }
  const legs: Crawler['legs'] = [];
  [-0.55, 0, 0.55].forEach((z, i) => {
    for (const side of [-1, 1]) {
      const upper = capsule(0.035, 0.75, skin);
      const lower = capsule(0.025, 0.9, skin);
      root.add(upper, lower);
      legs.push({ upper, lower, side, phase: i * 2.1 + (side > 0 ? Math.PI : 0), z });
    }
  });
  // the head: long, low, split down the middle by a mouth that opens sideways and down
  const head = new THREE.Group();
  head.position.set(0, 0.62, -1.0);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), skin);
  skull.scale.set(1, 0.8, 1.5);
  head.add(skull);
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), skin);
  jaw.scale.set(1, 1, 1.4);
  jaw.position.set(0, -0.03, -0.04);
  head.add(jaw);
  const throat = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), dark);
  throat.scale.set(1, 0.5, 1.2);
  throat.position.set(0, -0.04, -0.07);
  head.add(throat);
  for (let i = 0; i < 14; i++) { // needle teeth along the rim
    const a = (i / 13 - 0.5) * Math.PI * 0.9;
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.07, 4), teeth);
    t.position.set(Math.sin(a) * 0.12, -0.02, -0.06 - Math.cos(a) * 0.15);
    t.rotation.x = Math.PI;
    head.add(t);
  }
  for (const side of [-1, 1]) { // a cluster of small black eyes
    for (let k = 0; k < 3; k++) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.018 - k * 0.004, 8, 6), dark);
      e.position.set(side * (0.06 + k * 0.03), 0.07 - k * 0.012, -0.2 + k * 0.03);
      head.add(e);
    }
  }
  root.add(head);
  return { root, legs, head, jaw };
}

/** Puts the crawler's legs into a gait pose; `t` in seconds, `speed` 0 (still) .. 1 (rushing). */
export function poseCrawler(c: Crawler, t: number, speed: number, twitch = 0) {
  const hip = new THREE.Vector3(), knee = new THREE.Vector3(), foot = new THREE.Vector3();
  const set = (m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) => {
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  };
  for (const l of c.legs) {
    const ph = t * (4 + speed * 22) + l.phase;
    const swing = Math.sin(ph) * (0.12 + speed * 0.28) + (twitch ? Math.sin(t * 37 + l.phase * 5) * 0.03 * twitch : 0);
    const lift = Math.max(0, Math.cos(ph)) * (0.08 + speed * 0.2);
    hip.set(l.side * 0.12, 0.55, l.z);
    knee.set(l.side * 0.75, 0.95 + lift, l.z + swing * 0.6);
    foot.set(l.side * 0.95, 0, l.z + swing);
    set(l.upper, hip, knee);
    set(l.lower, knee, foot);
  }
  c.jaw.rotation.x = 0.15 + speed * 0.5 + (twitch ? Math.abs(Math.sin(t * 11)) * 0.3 * twitch : 0);
}

export interface Face {
  root: THREE.Group;
  /** uJaw: the jaw drops; uEyes: black pits; uGrin: a smile stretched past the cheeks, full of needle teeth; uSpread: eyes too big and too far apart. */
  uniforms: { uJaw: { value: number }; uEyes: { value: number }; uGrin: { value: number }; uSpread: { value: number }; uOpen: { value: number } };
}

/**
 * The head scan, centred and scaled to a real head (about 0.26 m), with a vertex/fragment patch:
 * vertices below the mouth line are pulled down by uJaw (the jaw opening past what is possible),
 * and fragments near the eye sockets turn black by uEyes. A black cavity sits behind the mouth so
 * the opening shows darkness. uGrin stretches the lip line outward and lifts its corners toward the
 * cheeks, and draws a black gap along it lined with needle teeth (computed in the original head
 * coordinates, so the teeth bend with the grin). uSpread makes the eye pits bigger and further apart.
 */
/**
 * Which creature wears the face. The same scan is bent into three different faces in the shader, so the three
 * creatures read as three things, not one bald man with three expressions:
 *  - human:     the face in the dark. A real face, its own skin texture: almost a person, which is what is wrong.
 *  - mannequin: the Watcher. Smoothed into a featureless mask: no nose, no lips, eyes closed under smooth lids, a
 *               seam where the mouth should be. At the lunge the seam splits into the grin and the eyes open black.
 *  - watcher:   the Watcher's own look: the human face smoothed chalk-white, black eyes, smiling wider each step.
 *  - crawler:   no longer human. The skull stretched long, cheeks sunk to the bone, no eyes (dark dents), and a
 *               jaw that unhinges to one side. Wet grey skin.
 */
export type FaceKind = 'human' | 'watcher' | 'mannequin' | 'crawler';

export function buildFace(geometry: THREE.BufferGeometry, map: THREE.Texture | null, tint = 0xcbbfb0, kind: FaceKind = 'human'): Face {
  const g = geometry.clone();
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const size = new THREE.Vector3(); bb.getSize(size);
  const centre = new THREE.Vector3(); bb.getCenter(centre);
  const k = 0.26 / size.y;
  g.translate(-centre.x, -centre.y, -centre.z);
  g.scale(k, k, k);
  g.computeBoundingBox();
  const front = g.boundingBox!.max.z;
  // Landmarks in the normalised head (measured on the scan, see tests/horror3d notes).
  const mouthY = -0.0075, eyeY = 0.05, eyeX = 0.021; // lip gap and eye centres (profile measured on the mesh; chin at -0.02, nose tip 0.04)
  const uniforms = { uJaw: { value: 0 }, uEyes: { value: 1 }, uGrin: { value: 0 }, uSpread: { value: 0 }, uOpen: { value: 1 } };
  const mat = new THREE.MeshStandardMaterial({ map: map ?? undefined, color: map ? 0xffffff : tint, roughness: kind === 'crawler' ? 0.32 : kind === 'mannequin' ? 0.92 : 0.75, metalness: 0 });
  const F = (v: number) => v.toFixed(4);
  // per-creature reshaping of the scan, in head space (position), before the jaw and grin move it
  const reshape = kind === 'mannequin' ? `
        // a smooth mask: anything standing proud of a gentle dome (nose, lips, brows) is shaved down onto it
        float dome = ${F(front - 0.013)} - 7.0 * position.x * position.x - 2.4 * pow(position.y - 0.02, 2.0);
        float onFace = smoothstep(-0.035, -0.01, position.y) * (1.0 - smoothstep(0.075, 0.1, position.y)) * step(abs(position.x), 0.06);
        transformed.z = mix(transformed.z, min(transformed.z, dome), onFace);`
    : kind === 'crawler' ? `
        // the skull stretched long above the eyes, the head narrowed, the cheeks sunk in, the chin drawn down
        float above = max(position.y - 0.05, 0.0);
        transformed.y += above * 0.75;
        transformed.x *= 0.84 - 0.25 * above;
        float cheek = exp(-pow((abs(position.x) - 0.032) / 0.012, 2.0)) * exp(-pow((position.y - 0.012) / 0.022, 2.0));
        transformed.z -= 0.014 * cheek * smoothstep(${F(front - 0.09)}, ${F(front - 0.02)}, position.z);
        float low = max(${F(mouthY)} - position.y, 0.0);
        transformed.y -= low * 0.45;
        // the eye sockets pushed in: shallow dents, nothing in them
        float sock = exp(-pow(length((vec2(abs(position.x), position.y) - vec2(${F(eyeX)}, ${F(eyeY)})) * vec2(1.0, 1.4)) / 0.016, 2.0));
        transformed.z -= 0.008 * sock;
        // no nose: shaved back to two slits' worth of bump
        float nose = (1.0 - smoothstep(0.01, 0.028, abs(position.x))) * smoothstep(-0.004, 0.01, position.y) * (1.0 - smoothstep(0.04, 0.055, position.y));
        transformed.z = mix(transformed.z, min(transformed.z, ${F(front - 0.034)}), nose);`
    : '';
  // the jaw unhinges sideways on the crawler, straight down on the others
  const jawSide = kind === 'crawler' ? 'transformed.x += uJaw * 0.03 * below * frontness;' : '';
  // what is drawn on the skin: black eye pits (human), closed lids and a mouth seam (mannequin), dark dents (crawler)
  const skin = kind === 'mannequin' ? `
        float isFront = step(${F(front - 0.07)}, vHead.z);
        float ex = ${F(eyeX)};
        // eyes closed: a thin dark crease under a smooth lid; at the lunge they open to black pits
        float lidL = abs((vHead.y - ${F(eyeY)}) + 6.0 * pow(vHead.x + ex, 2.0)) , lidR = abs((vHead.y - ${F(eyeY)}) + 6.0 * pow(vHead.x - ex, 2.0));
        float inL = 1.0 - smoothstep(0.0, 0.012, abs(vHead.x + ex)), inR = 1.0 - smoothstep(0.0, 0.012, abs(vHead.x - ex));
        float crease = max((1.0 - smoothstep(0.0006, 0.0016, lidL)) * inL, (1.0 - smoothstep(0.0006, 0.0016, lidR)) * inR);
        float pit = min(length((vHead.xy - vec2(-ex, ${F(eyeY)})) * vec2(1.0, 1.35)), length((vHead.xy - vec2(ex, ${F(eyeY)})) * vec2(1.0, 1.35)));
        float open = (1.0 - smoothstep(0.011, 0.02, pit)) * uEyes;
        // the seam where a mouth should be: longer as it comes closer
        float seamW = 0.012 + 0.03 * uGrin;
        float seam = (1.0 - smoothstep(0.0007, 0.0017, abs(vHead.y - (${F(mouthY + 0.004)})))) * (1.0 - smoothstep(seamW * 0.8, seamW, abs(vHead.x)));
        gl_FragColor.rgb *= 1.0 - max(max(crease * 0.85, seam * 0.9), open) * isFront;`
    : kind === 'crawler' ? `
        float isFront = step(${F(front - 0.08)}, vHead.z);
        float ex = ${F(eyeX)};
        float pit = min(length((vHead.xy - vec2(-ex, ${F(eyeY)})) * vec2(1.0, 1.4)), length((vHead.xy - vec2(ex, ${F(eyeY)})) * vec2(1.0, 1.4)));
        float dent = 1.0 - smoothstep(0.008, 0.024, pit);   // empty dark dents, no eyes
        // wet, mottled skin: darker veins
        float n = sin(vHead.x * 900.0 + sin(vHead.y * 700.0) * 3.0) * sin(vHead.y * 820.0 + vHead.x * 300.0);
        gl_FragColor.rgb *= (1.0 - 0.75 * dent * isFront) * (0.86 + 0.14 * n);`
    : `
        float ex = ${F(eyeX)};
        vec2 eL = vec2(-ex, ${F(eyeY)}), eR = vec2(ex, ${F(eyeY)});
        float pit = min(length((vHead.xy - eL) * vec2(1.0, 1.35)), length((vHead.xy - eR) * vec2(1.0, 1.35)));
        float isFront = step(${F(front - 0.07)}, vHead.z);
        float black = (1.0 - smoothstep(0.011, 0.02, pit)) * isFront * uEyes${kind === 'human' ? ' * (1.0 - step(0.02, uSpread))' : ''};
        gl_FragColor.rgb *= 1.0 - black;${kind === 'human' ? `
        // the big eyes (as it comes for you): painted on the skin so they follow the face. Huge pale bulging eyes,
        // bloodshot toward a bruised rim, a small grey iris and a pinprick pupil, staring straight ahead.
        if (uSpread > 0.02) {
          float R = 0.012 * (1.0 + 0.3 * uSpread);
          vec2 pL = vHead.xy - vec2(-ex * (1.0 + 0.12 * uSpread), ${F(eyeY)}), pR = vHead.xy - vec2(ex * (1.0 + 0.12 * uSpread), ${F(eyeY)});
          vec2 p = length(pL) < length(pR) ? pL : pR;
          float d = length(p * vec2(0.85, 1.25)) / R;              // almond-ish: wider than tall
          float eye = (1.0 - smoothstep(0.92, 1.0, d)) * isFront;
          vec3 white = mix(vec3(0.93, 0.9, 0.82), vec3(0.55, 0.22, 0.18), smoothstep(0.55, 1.0, d) * 0.8);
          float vein = smoothstep(0.75, 1.0, sin(atan(p.y, p.x) * 23.0) * 0.5 + 0.5) * smoothstep(0.45, 0.95, d);
          white = mix(white, vec3(0.5, 0.08, 0.06), vein * 0.5);
          float ir = length(p) / R;
          vec3 col = mix(white, vec3(0.25, 0.24, 0.21), 1.0 - smoothstep(0.24, 0.28, ir));
          col = mix(col, vec3(0.0), 1.0 - smoothstep(0.07, 0.1, ir));
          col += vec3(0.9) * (1.0 - smoothstep(0.0, 0.05, length(p / R - vec2(-0.12, 0.14))));  // a wet glint
          float rim = smoothstep(0.85, 1.0, d) * (1.0 - smoothstep(1.0, 1.35, d)) * isFront;
          gl_FragColor.rgb = mix(gl_FragColor.rgb * (1.0 - 0.45 * rim), col, eye);
        }` : ''}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uJaw = uniforms.uJaw;
    shader.uniforms.uEyes = uniforms.uEyes;
    shader.uniforms.uGrin = uniforms.uGrin;
    shader.uniforms.uSpread = uniforms.uSpread;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uJaw;\nuniform float uGrin;\nvarying vec3 vHead;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vHead = position;
        ${reshape}
        float below = clamp((${mouthY.toFixed(4)} - position.y) / 0.09, 0.0, 1.0);
        float frontness = smoothstep(${(front - 0.16).toFixed(4)}, ${front.toFixed(4)}, position.z);
        transformed.y -= uJaw * 0.11 * below * (0.35 + 0.65 * frontness);
        transformed.z += uJaw * 0.02 * below * frontness;
        transformed.x *= 1.0 + uJaw * 0.18 * below;
        ${jawSide}
        // the grin: the lip band stretches outward and its corners lift toward the cheeks
        float band = exp(-pow((position.y - (${mouthY.toFixed(4)})) / 0.024, 2.0)) * frontness;
        float xn = clamp(position.x / 0.04, -1.8, 1.8);
        transformed.x += uGrin * 0.006 * xn * band;
        transformed.y += uGrin * 0.008 * min(xn * xn, 2.6) * band;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uEyes;\nuniform float uGrin;\nuniform float uSpread;\nuniform float uJaw;\nvarying vec3 vHead;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>${skin}
`);
  };
  const head = new THREE.Mesh(g, mat);
  const cavity = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  cavity.scale.set(0.9, 0.8, 0.5);
  cavity.position.set(0, mouthY - 0.006, front - (kind === 'mannequin' ? 0.05 : 0.03)); // the mask is shaved back: keep the hole behind it
  const root = new THREE.Group();
  root.add(cavity, head);

  // Painted overlays that sit on the skin: a grin far wider than a mouth, and eyes too big and too far apart.
  const overlay = (tex: THREE.Texture, w: number, h: number, bend: number) => {
    const geo = new THREE.PlaneGeometry(w, h, 24, 4);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); pos.setZ(i, -bend * x * x); } // wrap around the face
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6 }));
    m.renderOrder = 2;
    return m;
  };
  const grin = overlay(GRIN_TEXTURE(), 0.1, 0.045, 14);
  // the mannequin's skin is shaved back ~1.3 cm onto its mask: its paint sits on that surface, not in front of it
  const sink = kind === 'mannequin' ? 0.012 : 0;
  grin.position.set(0, mouthY + 0.011, front - 0.009 - (kind === 'mannequin' ? 0.004 : 0)); // the crescent's dark band sits low in the texture: lift it over the lips
  const eyes = [-1, 1].map((side) => {
    const e = overlay(kind === 'human' ? STARE_TEXTURE(side) : EYE_TEXTURE(side), 0.026, 0.017, 0);
    e.position.set(side * eyeX, eyeY, front - 0.019 - sink);
    e.rotation.y = side * 0.3;
    return e;
  });
  root.add(grin, ...eyes);
  // the mannequin keeps its seam until the lunge; the crawler has no eyes to paint
  const grinFrom = kind === 'mannequin' ? 0.6 : 0.02;
  grin.onBeforeRender = () => {
    const k = uniforms.uGrin.value;
    // (never toggle .visible here: onBeforeRender is not called for invisible objects, so it could never come back)
    const on = k > grinFrom;
    // past 1 the smile keeps stretching: wider than the face, and taller as the corners climb
    // uOpen: the mouth CUTS open: a thin slit that tears outward from the middle and gapes, teeth showing
    const o = Math.min(1, Math.max(0, uniforms.uOpen.value));
    grin.scale.set((0.55 + 0.45 * k) * (0.14 + 0.86 * o), (0.8 + 0.35 * uniforms.uJaw.value) * (1 + 0.35 * Math.max(0, k - 1)) * (0.12 + 0.88 * Math.sqrt(o)), 1);
    (grin.material as THREE.MeshBasicMaterial).opacity = on ? Math.min(1, k * 1.6) : 0;
  };
  for (const [i, e] of eyes.entries()) {
    const side = i === 0 ? -1 : 1;
    e.onBeforeRender = () => {
      const s = uniforms.uSpread.value;
      const on = kind === 'watcher' && s > 0.02; // watcher: black almonds with a glint; human: painted in the shader; mannequin: holes; crawler: none
      e.position.x = side * eyeX * (1 + 0.38 * s);
      // wider set eyes sit further round the head; the face's big eyes bulge out past the brow (or the brow hides half)
      e.position.z = kind === 'human' ? front - 0.008 - 0.004 * s : front - 0.019 - sink - 0.006 * s;
      e.scale.setScalar(kind === 'human' ? 0.9 + 0.5 * s : 0.8 + 0.2 * s); // the face's eyes bulge, too big
      (e.material as THREE.MeshBasicMaterial).opacity = on ? Math.min(1, s * 1.5) : 0;
    };
  }
  return { root, uniforms };
}

let grinTex: THREE.CanvasTexture | null = null;
/** A crescent grin with two rows of needle teeth (drawn once, shared by every face). */
function GRIN_TEXTURE(): THREE.CanvasTexture {
  if (grinTex) return grinTex;
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d')!;
  const L = 18, R = 494;
  const u2 = (x: number) => Math.pow((x - 256) / 238, 2);
  const top = (x: number) => 120 - 82 * u2(x);   // upper lip: the corners curl far up
  const bot = (x: number) => 178 - 140 * u2(x);  // lower lip: meets the upper one high in the corners
  // the mouth: corners curl far up toward the cheeks
  g.beginPath();
  for (let x = L; x <= R; x += 4) g.lineTo(x, top(x));
  for (let x = R; x >= L; x -= 4) g.lineTo(x, bot(x));
  g.closePath();
  g.fillStyle = '#050101'; g.fill();
  g.lineWidth = 5; g.strokeStyle = 'rgba(70,8,8,0.9)'; g.stroke(); // raw lips
  // needle teeth: hanging from the top edge, rising from the bottom edge
  g.fillStyle = '#efe8d6';
  for (let x = L + 16; x < R - 10; x += 13) {
    const t = top(x), b = bot(x), gap = b - t, len = Math.min(gap * 0.48, 34) * (0.75 + 0.25 * Math.sin(x * 1.7));
    g.beginPath(); g.moveTo(x - 5, t + 1); g.lineTo(x + 5, t + 1); g.lineTo(x + 0.5, t + len); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(x - 1.5, b - 1); g.lineTo(x + 8.5, b - 1); g.lineTo(x + 3.5, b - len * 0.85); g.closePath(); g.fill();
  }
  grinTex = new THREE.CanvasTexture(c);
  grinTex.colorSpace = THREE.SRGBColorSpace;
  return grinTex;
}

const eyeTex: Partial<Record<number, THREE.CanvasTexture>> = {};
/** A large black almond eye with a tiny glint, slightly tilted outward. */
function EYE_TEXTURE(side: number): THREE.CanvasTexture {
  if (eyeTex[side]) return eyeTex[side]!;
  const c = document.createElement('canvas'); c.width = 256; c.height = 160;
  const g = c.getContext('2d')!;
  g.translate(128, 80); g.rotate(side * 0.18);
  const grad = g.createRadialGradient(0, 0, 10, 0, 0, 120);
  grad.addColorStop(0, '#000'); grad.addColorStop(0.75, '#020000'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.beginPath(); g.ellipse(0, 0, 118, 66, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(235,240,230,0.95)';
  g.beginPath(); g.arc(-side * 22, -14, 7, 0, Math.PI * 2); g.fill();      // the glint: it is looking at you
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  eyeTex[side] = t;
  return t;
}

const stareTex: Partial<Record<number, THREE.CanvasTexture>> = {};
/** The face in the dark: a huge, bulging, wet pale eye, bloodshot, with a pinprick pupil staring straight at you. */
function STARE_TEXTURE(side: number): THREE.CanvasTexture {
  if (stareTex[side]) return stareTex[side]!;
  const c = document.createElement('canvas'); c.width = 256; c.height = 160;
  const g = c.getContext('2d')!;
  g.translate(128, 80); g.rotate(side * 0.12);
  // an almond (pointed corners), not a circle: round reads as cartoon
  const almond = () => { g.beginPath(); g.moveTo(-122, 4); g.bezierCurveTo(-60, -78, 60, -78, 122, -2); g.bezierCurveTo(60, 62, -60, 62, -122, 4); g.closePath(); };
  g.save(); almond(); g.clip();
  const white = g.createRadialGradient(0, 0, 8, 0, 0, 120);
  white.addColorStop(0, '#f4f1e6'); white.addColorStop(0.7, '#d9d2c0'); white.addColorStop(1, '#7a5a50');
  g.fillStyle = white; g.fillRect(-128, -80, 256, 160);
  g.strokeStyle = 'rgba(120, 20, 20, 0.55)'; g.lineWidth = 1.6;        // blood vessels creeping in from the edges
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + Math.sin(i * 7.1) * 0.2;
    let x = Math.cos(a) * 118, y = Math.sin(a) * 72;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 4; k++) { x *= 0.8; y *= 0.8; g.lineTo(x + Math.sin(i * 3 + k) * 7, y + Math.cos(i * 5 + k) * 5); }
    g.stroke();
  }
  g.fillStyle = '#4a463c'; g.beginPath(); g.arc(-side * 6, -4, 13, 0, Math.PI * 2); g.fill();   // a small pale iris
  g.fillStyle = '#000'; g.beginPath(); g.arc(-side * 6, -4, 4, 0, Math.PI * 2); g.fill();       // the pinprick pupil
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(-side * 13, -11, 3, 0, Math.PI * 2); g.fill();
  // no drawn outline: the edges sink into a bruised, wet socket
  const rim = g.createRadialGradient(0, -6, 40, 0, -6, 128);
  rim.addColorStop(0, 'rgba(60,20,15,0)'); rim.addColorStop(0.8, 'rgba(60,20,15,0.12)'); rim.addColorStop(1, 'rgba(25,8,6,0.85)');
  //RIMTEST g.fillStyle = rim; g.fillRect(-128, -80, 256, 160);
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  stareTex[side] = t;
  return t;
}
