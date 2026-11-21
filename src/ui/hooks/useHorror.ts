import { useSyncExternalStore } from 'react';
import { horror } from '../../runtime';
import type { HorrorSnapshot } from '../../agents/horror/horrorAgent';

export function useHorror(): HorrorSnapshot {
  return useSyncExternalStore(horror.subscribe, horror.getSnapshot);
}
