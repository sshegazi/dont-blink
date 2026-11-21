import { useEffect, useState } from 'react';
import type { GameStore } from '../../core/gameStore';

/** Survival time for display. Re-renders only when the hundredths digit changes. */
export function useElapsed(store: GameStore, running: boolean): number {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    const tick = () => {
      setMs(Math.floor(store.elapsedMs() / 10) * 10);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [store, running]);
  return ms;
}
