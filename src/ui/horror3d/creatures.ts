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

export interface Face { root: THREE.Group; uniforms: { uJaw: { value: number }; uEyes: { value: number } } }

/**
 * The head scan, centred and scaled to a real head (about 0.26 m), with a vertex/fragment patch:
 * vertices below the mouth line are pulled down by uJaw (the jaw opening past what is possible),
 * and fragments near the eye sockets turn black by uEyes. A black cavity sits behind the mouth so
 * the opening shows darkness.
 */
export function buildFace(geometry: THREE.BufferGeometry, map: THREE.Texture | null, tint = 0xcbbfb0): Face {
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
  const mouthY = -0.045, eyeY = 0.022, eyeX = 0.032;
  const uniforms = { uJaw: { value: 0 }, uEyes: { value: 1 } };
  const mat = new THREE.MeshStandardMaterial({ map: map ?? undefined, color: map ? 0xffffff : tint, roughness: 0.75, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uJaw = uniforms.uJaw;
    shader.uniforms.uEyes = uniforms.uEyes;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uJaw;\nvarying vec3 vHead;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vHead = position;
        float below = clamp((${mouthY.toFixed(4)} - position.y) / 0.09, 0.0, 1.0);
        float frontness = smoothstep(${(front - 0.16).toFixed(4)}, ${front.toFixed(4)}, position.z);
        transformed.y -= uJaw * 0.11 * below * (0.35 + 0.65 * frontness);
        transformed.z += uJaw * 0.02 * below * frontness;
        transformed.x *= 1.0 + uJaw * 0.18 * below;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uEyes;\nvarying vec3 vHead;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        vec2 eL = vec2(-${eyeX.toFixed(4)}, ${eyeY.toFixed(4)}), eR = vec2(${eyeX.toFixed(4)}, ${eyeY.toFixed(4)});
        float pit = min(length((vHead.xy - eL) * vec2(1.0, 1.35)), length((vHead.xy - eR) * vec2(1.0, 1.35)));
        float isFront = step(${(front - 0.07).toFixed(4)}, vHead.z);
        float black = (1.0 - smoothstep(0.011, 0.02, pit)) * isFront * uEyes;
        gl_FragColor.rgb *= 1.0 - black;`);
  };
  const head = new THREE.Mesh(g, mat);
  const cavity = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  cavity.scale.set(0.8, 1.1, 0.5);
  cavity.position.set(0, mouthY - 0.015, front - 0.05);
  const root = new THREE.Group();
  root.add(cavity, head);
  return { root, uniforms };
}
