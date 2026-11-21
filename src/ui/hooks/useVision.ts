import { useSyncExternalStore } from 'react';
import { vision } from '../../runtime';
import type { VisionStatus } from '../../agents/vision/visionAgent';

export function useVision(): VisionStatus {
  return useSyncExternalStore(vision.subscribe, vision.getSnapshot);
}
