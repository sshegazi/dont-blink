import { useSyncExternalStore } from 'react';
import type { GameSnapshot, GameStore } from '../../core/gameStore';

/** Re-renders the component whenever the game phase or participant changes. */
export function useGame(store: GameStore): GameSnapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
