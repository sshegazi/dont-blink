import { useSyncExternalStore } from 'react';
import type { BufferGeometry, Texture } from 'three';
import { audio } from '../runtime';

/**
 * Preloads the 3D head scan (for the Face) and the recorded sounds before the timer may start, so the
 * first scare is never late or blank. Loading starts when this module is imported (app start); the
 * countdown waits for it. Everything is local (public/assets), nothing is fetched from the internet.
 */
const BASE = `${import.meta.env.BASE_URL}assets/dont-blink/models/head/`;

export interface HeadAsset { geometry: BufferGeometry; map: Texture | null }

type Status = 'loading' | 'ready' | 'error';
let status: Status = 'loading';
let error = '';
const listeners = new Set<() => void>();
const set = (s: Status, e = '') => { status = s; error = e; listeners.forEach((l) => l()); };

async function loadHead(): Promise<HeadAsset> {
  const [{ GLTFLoader }, THREE] = await Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'), import('three')]);
  const gltf = await new GLTFLoader().loadAsync(`${BASE}LeePerrySmith.glb`);
  let geometry: BufferGeometry | null = null;
  gltf.scene.traverse((o) => { if (!geometry && (o as { isMesh?: boolean }).isMesh) geometry = (o as unknown as { geometry: BufferGeometry }).geometry; });
  if (!geometry) throw new Error('head scan has no mesh');
  const map = await new THREE.TextureLoader().loadAsync(`${BASE}Map-COL.jpg`).catch(() => null);
  if (map) { map.colorSpace = THREE.SRGBColorSpace; map.flipY = false; }
  return { geometry, map };
}

/** Resolves to the head, or null if it could not be loaded (the Face then falls back to the Watcher's head). */
export const headAsset: Promise<HeadAsset | null> = typeof document === 'undefined'
  ? Promise.resolve(null)
  : loadHead().catch((e: unknown) => { error = String(e instanceof Error ? e.message : e); return null; });

export const sceneReady: Promise<void> = Promise.all([headAsset, audio.preload()])
  .then(([head]) => set(head ? 'ready' : 'error', error))
  .catch((e: unknown) => set('error', String(e instanceof Error ? e.message : e)));

export function useSceneAssets(): { status: Status; error: string } {
  const s = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => status);
  return { status: s, error };
}
