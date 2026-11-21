import { useSyncExternalStore } from 'react';
import { knowledge } from '../../runtime';
import type { KnowledgeSnapshot } from '../../agents/knowledge/knowledgeAgent';

export function useKnowledge(): KnowledgeSnapshot {
  return useSyncExternalStore(knowledge.subscribe, knowledge.getSnapshot);
}
