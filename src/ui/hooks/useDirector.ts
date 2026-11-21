import { useSyncExternalStore } from 'react';
import { director } from '../../runtime';
import type { DirectorSnapshot } from '../../agents/director/directorAgent';

export function useDirector(): DirectorSnapshot {
  return useSyncExternalStore(director.subscribe, director.getSnapshot);
}
