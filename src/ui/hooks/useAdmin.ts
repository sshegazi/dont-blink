import { useSyncExternalStore } from 'react';
import { pinGate, settings } from '../../runtime';
import { DEFAULT_SETTINGS } from '../../core/config';
import type { PinGateSnapshot } from '../../admin/pinGate';

export function usePinGate(): PinGateSnapshot {
  return useSyncExternalStore(pinGate.subscribe, pinGate.getSnapshot);
}

/** Re-renders when any Admin setting changes. The value itself is read from the live settings. */
export function useSettingsVersion(): number {
  return useSyncExternalStore(settings.subscribe, settings.getSnapshot);
}

export function useTestingMode(): boolean {
  useSettingsVersion();
  return DEFAULT_SETTINGS.admin.testingMode;
}
