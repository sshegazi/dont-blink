import { useSyncExternalStore } from 'react';
import { performanceAgent } from '../../runtime';
import type { PerformanceSnapshot } from '../../agents/performance/performanceAgent';

export function usePerformance(): PerformanceSnapshot {
  return useSyncExternalStore(performanceAgent.subscribe, performanceAgent.getSnapshot);
}
