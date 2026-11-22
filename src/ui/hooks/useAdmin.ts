import { useSyncExternalStore } from 'react';
import { demo, pinGate, settings } from '../../runtime';
import { DEFAULT_SETTINGS } from '../../core/config';
import type { PinGateSnapshot } from '../../admin/pinGate';
import type { DemoStatus } from '../../demo/demoController';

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

/** Demo mode (simulated participant): whether it is running, which profile, how many runs it has played. */
export function useDemo(): DemoStatus {
  return useSyncExternalStore(demo.subscribe, demo.getSnapshot);
}
