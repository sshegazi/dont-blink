import type { Place, WatcherDistance } from './horrorLibrary';
import type { Vec3 } from './audio';

/**
 * Places around the player, in metres. The player sits at the origin facing the screen (-z).
 * Behind the player is +z, so 'behind' really comes from behind on headphones (HRTF) and as a
 * centred, duller sound on speakers.
 */
const PLACES: Record<Exclude<Place, 'watcher'>, Vec3> = {
  center: { x: 0, y: 0, z: -1 },
  front: { x: 0.3, y: 0, z: -4 },
  front_far: { x: 0.5, y: 0, z: -14 },
  left: { x: -3.5, y: 0, z: -1 },
  right: { x: 3.5, y: 0, z: -1 },
  above: { x: 0.4, y: 2.6, z: -1.2 },
  behind: { x: 0, y: 0.2, z: 2.6 },
  behind_left: { x: -2.2, y: 0.2, z: 2.2 },
  behind_right: { x: 2.2, y: 0.2, z: 2.2 },
  beside_left: { x: -0.55, y: 0.1, z: 0.15 },
  beside_right: { x: 0.55, y: 0.1, z: 0.15 },
  far_left: { x: -11, y: 0.5, z: -5 },
  far_right: { x: 11, y: 0.5, z: -5 },
};

/** Where the Watcher's sounds come from, by how close it stands (it is down the corridor, in front). */
const WATCHER_AT: readonly Vec3[] = [
  { x: 0.4, y: 0, z: -16 },
  { x: 0.4, y: 0, z: -15 },
  { x: -0.6, y: 0, z: -9 },
  { x: 0.5, y: 0, z: -4.5 },
  { x: 0.1, y: 0.1, z: -1.2 },
];

export function placeOf(p: Place, watcher: WatcherDistance = 0): Vec3 {
  return p === 'watcher' ? { ...WATCHER_AT[watcher]! } : { ...PLACES[p] };
}

/** A random spot around the player for incidental sounds; `seconds` keeps it away from the centre. */
export function randomAround(random: () => number, minDist: number, maxDist: number, behindBias = 0.35): Vec3 {
  const behind = random() < behindBias;
  const angle = (random() * 0.8 + 0.1) * Math.PI;      // 18°..162° away from straight ahead/behind
  const side = random() < 0.5 ? -1 : 1;
  const d = minDist + random() * (maxDist - minDist);
  const x = side * Math.sin(angle) * d;
  const z = (behind ? 1 : -1) * Math.abs(Math.cos(angle)) * d;
  return { x, y: (random() - 0.3) * 1.5, z };
}
