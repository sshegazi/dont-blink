import type { StoredResult } from './stats';

/**
 * Where results live. IndexedDB in the browser (stays on this laptop; nothing leaves it), memory as
 * a fallback when IndexedDB is unavailable (some private-browsing modes) and in tests.
 */
export interface ResultStore {
  readonly kind: 'indexeddb' | 'memory';
  all(): Promise<StoredResult[]>;
  /** Saves (or overwrites) by session id, so saving the same run twice cannot duplicate it. */
  put(r: StoredResult): Promise<void>;
  /** Removes one result by session id. Removing one that is not there is not an error. */
  delete(sessionId: string): Promise<void>;
  clear(): Promise<void>;
}

/** Keeps exactly the four allowed fields, whatever object it is given (CLAUDE.md rule 4). */
export function sanitize(r: StoredResult): StoredResult {
  return { sessionId: String(r.sessionId), name: String(r.name).trim().slice(0, 40), survivalMs: Math.max(0, Math.round(r.survivalMs)), timestamp: Math.round(r.timestamp) };
}

export class MemoryResultStore implements ResultStore {
  readonly kind = 'memory' as const;
  private rows = new Map<string, StoredResult>();
  async all() { return [...this.rows.values()]; }
  async put(r: StoredResult) { const s = sanitize(r); this.rows.set(s.sessionId, s); }
  async delete(sessionId: string) { this.rows.delete(sessionId); }
  async clear() { this.rows.clear(); }
}

const DB = 'dont-blink';
const STORE = 'results';
const VERSION = 1;

export class IndexedDBResultStore implements ResultStore {
  readonly kind = 'indexeddb' as const;
  private dbp: Promise<IDBDatabase>;

  constructor(private factory: IDBFactory = indexedDB, private dbName = DB) {
    this.dbp = new Promise((resolve, reject) => {
      const req = this.factory.open(this.dbName, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'sessionId' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
      req.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'));
    });
  }

  /** Resolves once the database is open; rejects if IndexedDB cannot be used. */
  ready(): Promise<void> { return this.dbp.then(() => undefined); }

  async all(): Promise<StoredResult[]> {
    return this.tx('readonly', (s) => s.getAll() as IDBRequest<StoredResult[]>);
  }

  async put(r: StoredResult): Promise<void> {
    await this.tx('readwrite', (s) => s.put(sanitize(r)));
  }

  async delete(sessionId: string): Promise<void> {
    await this.tx('readwrite', (s) => s.delete(sessionId));
  }

  async clear(): Promise<void> {
    await this.tx('readwrite', (s) => s.clear());
  }

  private async tx<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.dbp;
    return new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = op(t.objectStore(STORE));
      let value: T;
      req.onsuccess = () => { value = req.result; };
      t.oncomplete = () => resolve(value);
      t.onerror = () => reject(t.error ?? req.error ?? new Error('IndexedDB transaction failed'));
      t.onabort = () => reject(t.error ?? new Error('IndexedDB transaction aborted'));
    });
  }
}

/** IndexedDB if it works on this browser, otherwise memory (results then last until the page reloads). */
export async function openResultStore(): Promise<ResultStore> {
  try {
    if (typeof indexedDB === 'undefined') return new MemoryResultStore();
    const s = new IndexedDBResultStore();
    await s.ready();
    return s;
  } catch {
    return new MemoryResultStore();
  }
}
