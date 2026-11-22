import { useSyncExternalStore } from 'react';
import { audio } from '../runtime';

/**
 * Preloads the glass room before the timer may start (brief: "Preload the room and both poses
 * before starting the timer"). Images are decoded, sounds are decoded by the audio engine.
 * Loading starts when this module is imported (app start); the countdown waits for it.
 */
const BASE = `${import.meta.env.BASE_URL}assets/dont-blink/glass/art/`;
export const ART = {
  room: `${BASE}room.webp`,
  listening: `${BASE}hollow-listening.webp`,
  contact: `${BASE}hollow-contact.webp`,
  lampDip: `${BASE}lamp-dip.webp`,
  mist: `${BASE}pane-mist.webp`,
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
