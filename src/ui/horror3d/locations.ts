import * as THREE from 'three';
import { wallTexture, floorTexture, ceilingTexture } from './textures';
import { buildWatcher, type Watcher } from './creatures';

/**
 * More of the facility, each with its own grey security camera (like CAM 02), so the feed can cycle between places
 * the way the "SHIFT" reference cycles its cameras. Each place is built far from the corridor (they never see each
 * other) and holds one figure that the 3D feed poses per event and take:
 *  - CAM 03, STAIRWELL B: a concrete flight going down into the dark; something stands at the bottom, looking up.
 *  - CAM 04, INTAKE: rows of plastic chairs and a desk; someone stands in the corner facing the wall.
 *  - CAM 05, WEST WING: a long pale hallway (the "Pink Hallway" reference): carpet, doors, something at the end.
 * The rooms are lit only by the camera's own infrared lamp and one dim room light that the feed moves into the room
 * on screen, so adding rooms adds no per-frame lighting cost.
 */
export type LocationId = 'cam3' | 'cam4' | 'cam5';
export interface Location {
  id: LocationId;
  label: string;   // 'CAM 03'
  tag: string;     // 'STAIRWELL B · LEVEL 3'
  camera: THREE.PerspectiveCamera;
  figure: Watcher;
  /** Where the room's one dim light hangs. */
  lamp: THREE.Vector3;
  /** Spots the figure can stand in (by take / beat). */
  spots: THREE.Vector3[];
}

const mat = (map: THREE.Texture, color = 0xffffff, rough = 0.9) => new THREE.MeshStandardMaterial({ map, color, roughness: rough });
const plane = (w: number, h: number, m: THREE.Material) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
const box = (w: number, h: number, d: number, m: THREE.Material) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);

export function buildLocations(scene: THREE.Scene, skin: THREE.Material, eyes: THREE.Material): Location[] {
  return [stairwell(scene, skin, eyes), intake(scene, skin, eyes), westWing(scene, skin, eyes)];
}

/** CAM 03: a camera high on the top landing, looking down a long concrete flight to a landing in the dark. */
function stairwell(scene: THREE.Scene, skin: THREE.Material, eyes: THREE.Material): Location {
  const X = 60, g = new THREE.Group(); g.position.set(X, 0, 0); scene.add(g);
  const concrete = mat(wallTexture(), 0x9c9c94), floor = mat(floorTexture(), 0x8a8a84);
  const W = 2.4, steps = 16, rise = 0.18, run = 0.3;
  const nosing = new THREE.MeshStandardMaterial({ color: 0xcfcfc4, roughness: 0.6 });
  for (let i = 0; i < steps; i++) {                      // the flight goes down, away from the camera
    const s = box(W, rise, run, floor);
    s.position.set(0, -i * rise - rise / 2, -1 - i * run);
    g.add(s);
    const nose = box(W - 0.1, 0.025, 0.05, nosing);        // worn pale edges: the flight reads as stairs in the dark
    nose.position.set(0, -i * rise - 0.012, -1 - i * run + run / 2 - 0.03);
    g.add(nose);
  }
  const landingY = -steps * rise, landingZ = -1 - steps * run - 1.2;
  const landing = plane(W, 2.6, floor); landing.rotation.x = -Math.PI / 2; landing.position.set(0, landingY, landingZ); g.add(landing);
  const top = plane(W, 2, floor); top.rotation.x = -Math.PI / 2; top.position.set(0, 0, 0); g.add(top);
  for (const s of [-1, 1]) {                             // tall walls along the flight
    const wall = plane(9, 7, concrete); wall.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
    wall.position.set(s * W / 2, landingY + 3.2, -3.5); g.add(wall);
  }
  const end = plane(W, 7, concrete); end.position.set(0, landingY + 3.2, landingZ - 1.3); g.add(end);
  const back = plane(W, 7, concrete); back.rotation.y = Math.PI; back.position.set(0, 1.5, 1.2); g.add(back);
  const ceil = plane(W, 9, mat(ceilingTexture(), 0x777770)); ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 3.2, -3.5); g.add(ceil);
  // a handrail down the left side, and a doorway into black on the landing
  const rail = new THREE.MeshStandardMaterial({ color: 0x55574e, roughness: 0.5, metalness: 0.4 });
  const len = Math.hypot(steps * rise, steps * run);
  const bar = box(0.05, 0.05, len, rail); bar.position.set(-W / 2 + 0.12, 0.9 - (steps * rise) / 2, -1 - (steps * run) / 2);
  bar.rotation.x = Math.atan2(steps * rise, steps * run); g.add(bar);
  const door = plane(0.95, 2.05, new THREE.MeshBasicMaterial({ color: 0x000000 }));
  door.rotation.y = -Math.PI / 2; door.position.set(W / 2 - 0.01, landingY + 1.03, landingZ - 0.2); g.add(door);
  const lampBox = box(0.25, 0.12, 0.12, new THREE.MeshBasicMaterial({ color: 0x8a8f80 })); // a caged emergency lamp
  lampBox.position.set(0, landingY + 2.6, landingZ - 1.25); g.add(lampBox);

  const camera = new THREE.PerspectiveCamera(66, 16 / 9, 0.05, 40);
  camera.position.set(X + 0.95, 2.9, 1.0);
  camera.lookAt(X - 0.25, landingY + 1.0, landingZ + 0.6);
  const figure = buildWatcher(skin, eyes, 2.3); figure.root.visible = false; scene.add(figure.root);
  return {
    id: 'cam3', label: 'CAM 03', tag: 'STAIRWELL B · LEVEL 3', camera, figure,
    lamp: new THREE.Vector3(X, landingY + 2.1, landingZ + 0.6),
    spots: [
      new THREE.Vector3(X + 0.2, landingY, landingZ),          // at the bottom of the stairs
      new THREE.Vector3(X - 0.3, -steps * rise * 0.45, -1 - steps * run * 0.45), // halfway up
    ],
  };
}

/** CAM 04: an intake waiting room. Rows of chairs facing a desk; a corner the camera looks straight at. */
function intake(scene: THREE.Scene, skin: THREE.Material, eyes: THREE.Material): Location {
  const X = 120, g = new THREE.Group(); g.position.set(X, 0, 0); scene.add(g);
  const W = 6, D = 7, H = 2.7;
  const wall = mat(wallTexture(), 0xb5b7a8), floor = mat(floorTexture(), 0x9aa092);
  const f = plane(W, D, floor); f.rotation.x = -Math.PI / 2; f.position.set(0, 0, -D / 2); g.add(f);
  const c = plane(W, D, mat(ceilingTexture())); c.rotation.x = Math.PI / 2; c.position.set(0, H, -D / 2); g.add(c);
  const back = plane(W, H, wall); back.position.set(0, H / 2, -D); g.add(back);
  const front = plane(W, H, wall); front.rotation.y = Math.PI; front.position.set(0, H / 2, 0); g.add(front);
  for (const s of [-1, 1]) { const w = plane(D, H, wall); w.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2; w.position.set(s * W / 2, H / 2, -D / 2); g.add(w); }
  const plastic = new THREE.MeshStandardMaterial({ color: 0x6f7a72, roughness: 0.6 }), steel = new THREE.MeshStandardMaterial({ color: 0x4d4f48, roughness: 0.4, metalness: 0.5 });
  for (let row = 0; row < 3; row++) for (let i = 0; i < 5; i++) {   // rows of joined plastic chairs
    const x = -1.6 + i * 0.62, z = -2.2 - row * 1.15;
    const seat = box(0.5, 0.06, 0.46, plastic); seat.position.set(x, 0.45, z); g.add(seat);
    const backrest = box(0.5, 0.5, 0.05, plastic); backrest.position.set(x, 0.72, z + 0.22); g.add(backrest);
    const leg = box(0.04, 0.45, 0.04, steel); leg.position.set(x, 0.22, z); g.add(leg);
  }
  const desk = box(1.8, 0.95, 0.7, mat(wallTexture(), 0x76786c, 0.7)); desk.position.set(1.6, 0.47, -6.1); g.add(desk);
  const door = plane(0.95, 2.1, new THREE.MeshBasicMaterial({ color: 0x000000 })); door.position.set(-1.9, 1.05, -D + 0.01); g.add(door);
  const sign = box(0.6, 0.18, 0.02, new THREE.MeshBasicMaterial({ color: 0x6f8f70 })); sign.position.set(-1.9, 2.35, -D + 0.02); g.add(sign);

  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 40);
  camera.position.set(X + 2.6, 2.5, -0.35);
  camera.lookAt(X - 2.2, 0.9, -5.8);
  const figure = buildWatcher(skin, eyes, 2.1); figure.root.visible = false; scene.add(figure.root);
  return {
    id: 'cam4', label: 'CAM 04', tag: 'INTAKE · ROOM 4', camera, figure,
    lamp: new THREE.Vector3(X, H - 0.3, -3.5),
    spots: [
      new THREE.Vector3(X - 2.55, 0, -6.55),   // in the far corner, facing the wall
      new THREE.Vector3(X - 0.4, 0, -3.9),     // among the chairs, much closer
    ],
  };
}

/** CAM 05: a long, pale, carpeted hallway of identical doors; the far end is lost in the dark. */
function westWing(scene: THREE.Scene, skin: THREE.Material, eyes: THREE.Material): Location {
  const X = 180, g = new THREE.Group(); g.position.set(X, 0, 0); scene.add(g);
  const W = 2.0, H = 2.6, L = 34;
  const paper = mat(wallTexture(), 0xd6b8b0), carpet = mat(floorTexture(), 0x9b7f78);   // faded pink, liminal
  const f = plane(W, L, carpet); f.rotation.x = -Math.PI / 2; f.position.set(0, 0, -L / 2 + 1); g.add(f);
  const c = plane(W, L, mat(ceilingTexture(), 0xd8cfc6)); c.rotation.x = Math.PI / 2; c.position.set(0, H, -L / 2 + 1); g.add(c);
  for (const s of [-1, 1]) { const w = plane(L, H, paper); w.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2; w.position.set(s * W / 2, H / 2, -L / 2 + 1); g.add(w); }
  const back = plane(W, H, paper); back.rotation.y = Math.PI; back.position.set(0, H / 2, 1.2); g.add(back);
  const doorM = new THREE.MeshStandardMaterial({ color: 0x5e463f, roughness: 0.7 });
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) {                     // identical doors, forever
    const d = plane(0.85, 2.0, doorM); d.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
    d.position.set(s * (W / 2 - 0.01), 1.0, -2.5 - i * 3.4 - (s > 0 ? 1.7 : 0)); g.add(d);
  }
  const endVoid = plane(W, H, new THREE.MeshBasicMaterial({ color: 0x000000 })); endVoid.position.set(0, H / 2, -L + 1); g.add(endVoid);

  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 50);
  camera.position.set(X + 0.6, 2.35, 0.8);
  camera.lookAt(X - 0.1, 1.2, -20);
  const figure = buildWatcher(skin, eyes, 2.4); figure.root.visible = false; scene.add(figure.root);
  return {
    id: 'cam5', label: 'CAM 05', tag: 'WEST WING · HALL', camera, figure,
    lamp: new THREE.Vector3(X, H - 0.25, -11),
    spots: [
      new THREE.Vector3(X, 0, -15),     // far down the hall
      new THREE.Vector3(X + 0.2, 0, -4.5), // much closer
    ],
  };
}
