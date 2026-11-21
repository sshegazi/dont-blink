import { useSyncExternalStore } from 'react';
import { orchestrator } from '../../runtime';
import type { OrchestratorSnapshot } from '../../orchestrator/orchestrator';

export function useOrchestrator(): OrchestratorSnapshot {
  return useSyncExternalStore(orchestrator.subscribe, orchestrator.getSnapshot);
}
