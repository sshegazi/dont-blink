import type { EventMap, EventName } from './events';

type Handler<K extends EventName> = (payload: EventMap[K]) => void;

export interface BusRecord { name: EventName; payload: unknown; t: number }

/** Synchronous typed pub/sub. Handler errors are isolated so one agent cannot crash another. */
export class EventBus {
  private handlers = new Map<EventName, Set<Handler<any>>>();
  private anyHandlers = new Set<(r: BusRecord) => void>();
  private history: BusRecord[] = [];
  constructor(private now: () => number = () => performance.now(), private historyLimit = 500) {}

  on<K extends EventName>(name: K, h: Handler<K>): () => void {
    let set = this.handlers.get(name);
    if (!set) this.handlers.set(name, (set = new Set()));
    set.add(h);
    return () => set!.delete(h);
  }

  onAny(h: (r: BusRecord) => void): () => void {
    this.anyHandlers.add(h);
    return () => this.anyHandlers.delete(h);
  }

  emit<K extends EventName>(name: K, payload: EventMap[K]): void {
    const rec: BusRecord = { name, payload, t: this.now() };
    this.history.push(rec);
    if (this.history.length > this.historyLimit) this.history.shift();
    for (const h of [...(this.handlers.get(name) ?? [])]) this.safe(() => h(payload));
    for (const h of [...this.anyHandlers]) this.safe(() => h(rec));
  }

  getHistory(): readonly BusRecord[] { return this.history; }

  private safe(fn: () => void) {
    try { fn(); } catch (err) { console.error('[EventBus] handler error', err); }
  }
}
