import type { EventBus } from '../../core/eventBus';
import { EVENT_FRAMES } from '../../ai/kb/eventFrames';

/**
 * PLACEHOLDER until the Horror Agent exists (Phase 6). It plays no visuals or sound: it only
 * reports that a selected event started and later completed, so the Knowledge Base sees cooldowns
 * and the Director can be watched making decisions in a real run. Phase 6 replaces this file.
 */
export class PlaceholderExecutor {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private current: string | null = null;

  constructor(private bus: EventBus, private schedule: (fn: () => void, ms: number) => ReturnType<typeof setTimeout> = (fn, ms) => setTimeout(fn, ms)) {
    bus.on('HORROR_EVENT_SELECTED', ({ eventId }) => this.start(eventId));
    bus.on('PHASE_CHANGED', ({ to }) => { if (to !== 'ACTIVE') this.cancel(); });
  }

  private start(eventId: string): void {
    const f = EVENT_FRAMES.find((x) => x.id === eventId);
    if (!f || this.current) return;
    this.current = eventId;
    this.bus.emit('HORROR_EVENT_STARTED', { eventId, durationMs: f.durationMs });
    this.timer = this.schedule(() => this.finish(false), f.durationMs);
  }
  private finish(cancelled: boolean): void {
    if (!this.current) return;
    const id = this.current; this.current = null; this.timer = null;
    this.bus.emit('HORROR_EVENT_COMPLETED', { eventId: id, cancelled });
  }
  private cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.finish(true);
  }
}
