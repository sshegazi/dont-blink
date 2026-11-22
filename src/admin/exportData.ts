import { sanitize } from '../agents/performance/resultStore';
import type { StoredResult } from '../agents/performance/stats';

/**
 * Export and import of results. Only the four stored fields ever appear (CLAUDE.md rule 4):
 * session id, name, survival time, timestamp. Nothing here touches a camera frame or a face.
 */

export const EXPORT_FORMAT = 'dont-blink-results';
export const EXPORT_VERSION = 1;
export const MAX_IMPORT_BYTES = 5_000_000;
export const MAX_IMPORT_ROWS = 50_000;
const MAX_SURVIVAL_MS = 24 * 3_600_000;
const MAX_TIMESTAMP = 8_640_000_000_000_000; // largest valid JavaScript Date

export const CSV_HEADER = ['name', 'survival_seconds', 'survival_ms', 'ended_at_utc', 'session_id'] as const;

/**
 * One CSV cell. A text cell that starts with = + - @ (or a tab or carriage return) would be run as a
 * formula by Excel or Sheets, and names are typed by visitors, so such a cell gets a leading apostrophe.
 */
export function csvCell(value: string | number): string {
  let s = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV with a byte-order mark (Excel then reads the UTF-8 names correctly) and CRLF line ends. */
export function toCsv(rows: readonly StoredResult[]): string {
  const lines = [CSV_HEADER.join(',')];
  for (const r of rows) {
    lines.push([
      csvCell(r.name),
      (r.survivalMs / 1000).toFixed(3),
      String(r.survivalMs),
      new Date(r.timestamp).toISOString(),
      csvCell(r.sessionId),
    ].join(','));
  }
  return `﻿${lines.join('\r\n')}\r\n`;
}

export function toJson(rows: readonly StoredResult[], now: Date): string {
  const results = rows.map((r) => {
    const s = sanitize(r);
    return { sessionId: s.sessionId, name: s.name, survivalMs: s.survivalMs, timestamp: s.timestamp };
  });
  return JSON.stringify({ format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedAt: now.toISOString(), count: results.length, results }, null, 2);
}

export function exportFileName(kind: 'csv' | 'json', now: Date): string {
  return `dont-blink-results-${now.toISOString().slice(0, 10)}.${kind}`;
}

export interface ImportRejection { index: number; reason: string }
export interface ParsedImport {
  rows: StoredResult[];
  rejected: ImportRejection[];
  /** Set when the whole file is unusable. */
  error: string | null;
}

/** Control characters in a name (line breaks, escape codes) are dropped; the name is then trimmed and cut. */
function cleanName(v: string): string {
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
}

/**
 * Reads a JSON backup made by toJson (or a bare array of results). Every row is checked on its own:
 * a bad row is rejected with a reason and the good rows are still returned, so one typo in a file
 * does not lose the rest. Unknown fields are dropped, never stored.
 */
export function parseImport(text: string): ParsedImport {
  const fail = (error: string): ParsedImport => ({ rows: [], rejected: [], error });
  if (text.length > MAX_IMPORT_BYTES) return fail('That file is larger than 5 MB, so it is not a results backup.');
  let data: unknown;
  try { data = JSON.parse(text.replace(/^﻿/, '')); } catch { return fail('That file is not valid JSON. Import a file made by "Export JSON".'); }

  let list: unknown;
  if (Array.isArray(data)) list = data;
  else if (data && typeof data === 'object') {
    const o = data as { format?: unknown; version?: unknown; results?: unknown };
    if (o.format !== undefined && o.format !== EXPORT_FORMAT) return fail('That file is not a DON’T BLINK results backup.');
    if (typeof o.version === 'number' && o.version > EXPORT_VERSION) return fail('That backup was made by a newer version of the app.');
    list = o.results;
  }
  if (!Array.isArray(list)) return fail('No results list found in that file.');
  if (list.length > MAX_IMPORT_ROWS) return fail(`That file has more than ${MAX_IMPORT_ROWS} results.`);

  const rows: StoredResult[] = [];
  const rejected: ImportRejection[] = [];
  const seen = new Set<string>();
  list.forEach((item, index) => {
    const bad = (reason: string) => rejected.push({ index, reason });
    if (!item || typeof item !== 'object') return bad('not an object');
    const o = item as Record<string, unknown>;
    if (typeof o.sessionId !== 'string' || !o.sessionId.trim() || o.sessionId.length > 100) return bad('missing or invalid sessionId');
    if (typeof o.name !== 'string') return bad('missing name');
    if (typeof o.survivalMs !== 'number' || !Number.isFinite(o.survivalMs) || o.survivalMs < 0 || o.survivalMs > MAX_SURVIVAL_MS) return bad('survivalMs is not a sensible number');
    if (typeof o.timestamp !== 'number' || !Number.isFinite(o.timestamp) || o.timestamp < 0 || o.timestamp > MAX_TIMESTAMP) return bad('timestamp is not a valid time');
    const sessionId = o.sessionId.trim();
    if (seen.has(sessionId)) return bad('sessionId appears twice in the file');
    seen.add(sessionId);
    rows.push(sanitize({ sessionId, name: cleanName(o.name) || 'Anonymous', survivalMs: o.survivalMs, timestamp: o.timestamp }));
  });
  return { rows, rejected, error: null };
}
