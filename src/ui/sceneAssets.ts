import { useSyncExternalStore } from 'react';
import { audio } from '../runtime';

/**
 * Preloads the monster faces and the recorded sounds before the timer may start, so the first
 * jumpscare is never late or blank. Loading starts when this module is imported (app start);
 * the countdown waits for it.
 */
const BASE = `${import.meta.env.BASE_URL}assets/dont-blink/monsters/`;
export const ART = {
  faceFolded: `${BASE}face-folded.webp`,
  faceHollow: `${BASE}face-hollow.webp`,
  crawler: `${BASE}crawler.webp`,
} as const;

type Status = 'loading' | 'ready' | 'error';
let status: Status = 'loading';
let error = '';
const listeners = new Set<() => void>();
const set = (s: Status, e = '') => { status = s; error = e; listeners.forEach((l) => l()); };

function loadImage(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => { img.decode().catch(() => {}).finally(resolve); };
    img.onerror = () => reject(new Error(`could not load ${src.split('/').pop()}`));
    img.src = src;
  });
}

export const sceneReady: Promise<void> = Promise.all([...Object.values(ART).map(loadImage), audio.preload()])
  .then(() => set('ready'))
  .catch((e: unknown) => set('error', String(e instanceof Error ? e.message : e)));

export function useSceneAssets(): { status: Status; error: string } {
  const s = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => status);
  return { status: s, error };
}
