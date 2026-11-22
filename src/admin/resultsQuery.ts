import { participantKey, type StoredResult } from '../agents/performance/stats';

export type SortKey = 'time' | 'name' | 'date';
export type SortDir = 'asc' | 'desc';

const pad = (n: number) => String(n).padStart(2, '0');

/** Local date and time as "2026-11-21 14:05", the same text the table shows and the search matches. */
export function localStamp(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Search box rules. Words are combined with AND. A word matches the participant's name, the start of
 * the date ("2026-11"), or any part of the session id. ">30" and "<10" keep results that lasted more
 * than 30 s or less than 10 s.
 */
export function filterResults(rows: readonly StoredResult[], text: string): StoredResult[] {
  const words = text.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...rows];
  return rows.filter((r) => {
    const name = participantKey(r.name);
    const id = r.sessionId.toLocaleLowerCase();
    const stamp = localStamp(r.timestamp);
    return words.every((w) => {
      const m = /^([<>])(\d+(?:\.\d+)?)$/.exec(w);
      if (m) return m[1] === '>' ? r.survivalMs > Number(m[2]) * 1000 : r.survivalMs < Number(m[2]) * 1000;
      return name.includes(w) || id.includes(w) || stamp.startsWith(w);
    });
  });
}

export function sortResults(rows: readonly StoredResult[], key: SortKey, dir: SortDir): StoredResult[] {
  const sign = dir === 'asc' ? 1 : -1;
  const value = (r: StoredResult): number | string => (key === 'time' ? r.survivalMs : key === 'date' ? r.timestamp : participantKey(r.name));
  return [...rows].sort((a, b) => {
    const x = value(a); const y = value(b);
    const c = typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number);
    return c !== 0 ? sign * c : a.timestamp - b.timestamp || a.sessionId.localeCompare(b.sessionId);
  });
}

export interface ResultsQuery { text: string; sortKey: SortKey; dir: SortDir }

export function queryResults(rows: readonly StoredResult[], q: ResultsQuery): StoredResult[] {
  return sortResults(filterResults(rows, q.text), q.sortKey, q.dir);
}
