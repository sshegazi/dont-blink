/** The few string-key storage calls Admin Mode needs. localStorage in the browser, a Map in tests. */
export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export class MemoryKeyValueStore implements KeyValueStore {
  private m = new Map<string, string>();
  get(key: string) { return this.m.get(key) ?? null; }
  set(key: string, value: string) { this.m.set(key, value); }
  remove(key: string) { this.m.delete(key); }
}

/**
 * localStorage when the browser allows it (it can throw in private windows or when site data is
 * blocked), otherwise memory: Admin Mode still works, settings then last until the page reloads.
 */
export function browserKeyValueStore(): KeyValueStore {
  const fallback = new MemoryKeyValueStore();
  try {
    const ls = window.localStorage;
    ls.setItem('dont-blink.probe', '1');
    ls.removeItem('dont-blink.probe');
    return {
      get: (k) => { try { return ls.getItem(k); } catch { return fallback.get(k); } },
      set: (k, v) => { try { ls.setItem(k, v); } catch { fallback.set(k, v); } },
      remove: (k) => { try { ls.removeItem(k); } catch { fallback.remove(k); } },
    };
  } catch {
    return fallback;
  }
}
