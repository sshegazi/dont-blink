import { useSyncExternalStore } from 'react';
import { mirror, type MirrorSnapshot } from './mirror';

export function useMirror(): MirrorSnapshot {
  return useSyncExternalStore(mirror.subscribe, mirror.getSnapshot);
}
