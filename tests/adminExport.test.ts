import { describe, it, expect } from 'vitest';
import type { StoredResult } from '../src/agents/performance/stats';
import { csvCell, toCsv, toJson, parseImport, exportFileName, MAX_IMPORT_BYTES } from '../src/admin/exportData';
import { filterResults, sortResults, queryResults, localStamp } from '../src/admin/resultsQuery';

const R = (sessionId: string, name: string, survivalMs: number, timestamp = 1_700_000_000_000): StoredResult => ({ sessionId, name, survivalMs, timestamp });

describe('CSV export', () => {
  it('has a byte-order mark, a header, CRLF line ends and seconds with three decimals', () => {
    const csv = toCsv([R('s1', 'Ada', 12_345, Date.UTC(2026, 10, 21, 12, 0, 0))]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1)).toBe('name,survival_seconds,survival_ms,ended_at_utc,session_id\r\nAda,12.345,12345,2026-11-21T12:00:00.000Z,s1\r\n');
  });
  it('quotes commas, quotes and line breaks, and doubles inner quotes', () => {
    expect(csvCell('Doe, Jane')).toBe('"Doe, Jane"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('a\nb')).toBe('"a\nb"');
  });
  it('defuses spreadsheet formulas typed as a name', () => {
    for (const evil of ['=1+1', '+1', '-1', '@SUM(A1)', '=HYPERLINK("http://x")', '\tcmd']) {
      expect(csvCell(evil).replace(/^"/, '').startsWith("'")).toBe(true);
    }
    expect(csvCell('Ada')).toBe('Ada');
    expect(csvCell(-5)).toBe('-5'); // numbers are not text and stay numbers
  });
  it('writes only the five columns, whatever extra fields an object carries', () => {
    const withExtra = { ...R('s1', 'Ada', 1000), faceImage: 'data:image/png;base64,AAAA' } as StoredResult;
    const csv = toCsv([withExtra]);
    expect(csv).not.toContain('data:image');
    expect(csv.split('\r\n')[1]!.split(',')).toHaveLength(5);
  });
});

describe('JSON export and import', () => {
  const rows = [R('s1', 'Ada', 12_000, 100), R('s2', 'Bo', 30_000, 200)];
  it('round-trips exactly', () => {
    const parsed = parseImport(toJson(rows, new Date('2026-11-21T10:00:00Z')));
    expect(parsed.error).toBeNull();
    expect(parsed.rejected).toEqual([]);
    expect(parsed.rows).toEqual(rows);
  });
  it('the file carries format, version, export time and count, and only the four fields per result', () => {
    const o = JSON.parse(toJson([{ ...rows[0]!, face: 'x' } as StoredResult], new Date('2026-11-21T10:00:00Z')));
    expect(o).toMatchObject({ format: 'dont-blink-results', version: 1, exportedAt: '2026-11-21T10:00:00.000Z', count: 1 });
    expect(Object.keys(o.results[0]).sort()).toEqual(['name', 'sessionId', 'survivalMs', 'timestamp']);
  });
  it('accepts a bare list of results', () => {
    expect(parseImport(JSON.stringify(rows)).rows).toHaveLength(2);
  });
  it('refuses a file that is not JSON, is the wrong kind, is too new or too big', () => {
    expect(parseImport('not json').error).toMatch(/not valid JSON/);
    expect(parseImport('{"format":"something-else","results":[]}').error).toMatch(/not a DON/);
    expect(parseImport('{"format":"dont-blink-results","version":99,"results":[]}').error).toMatch(/newer/);
    expect(parseImport('{"results":5}').error).toMatch(/No results list/);
    expect(parseImport('x'.repeat(MAX_IMPORT_BYTES + 1)).error).toMatch(/larger than 5 MB/);
  });
  it('rejects bad rows one by one and keeps the good ones', () => {
    const text = JSON.stringify({ results: [
      rows[0],
      { sessionId: '', name: 'x', survivalMs: 1, timestamp: 1 },
      { sessionId: 'a', name: 'x', survivalMs: -5, timestamp: 1 },
      { sessionId: 'b', name: 'x', survivalMs: 99_999_999_999, timestamp: 1 },
      { sessionId: 'c', name: 'x', survivalMs: 'fast', timestamp: 1 },
      { sessionId: 'd', name: 'x', survivalMs: 1, timestamp: NaN },
      { sessionId: 'e', survivalMs: 1, timestamp: 1 },
      'text',
      null,
      { ...rows[0] },
    ] });
    const p = parseImport(text);
    expect(p.rows.map((r) => r.sessionId)).toEqual(['s1']);
    expect(p.rejected.map((r) => r.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(p.rejected[8]!.reason).toMatch(/twice/);
  });
  it('drops unknown fields, cleans names and never lets an image field through', () => {
    const p = parseImport(JSON.stringify([{ sessionId: 's', name: '  A\nd\u0007a  ', survivalMs: 1500.6, timestamp: 5, photo: 'data:image/png;base64,AAAA', note: 'x' }]));
    expect(p.rows).toEqual([{ sessionId: 's', name: 'A d a', survivalMs: 1501, timestamp: 5 }]);
    expect(Object.keys(p.rows[0]!).sort()).toEqual(['name', 'sessionId', 'survivalMs', 'timestamp']);
  });
  it('an empty name becomes Anonymous; very long names are cut to 40 characters', () => {
    const p = parseImport(JSON.stringify([
      { sessionId: 'a', name: '   ', survivalMs: 1, timestamp: 1 },
      { sessionId: 'b', name: 'x'.repeat(80), survivalMs: 1, timestamp: 1 },
    ]));
    expect(p.rows[0]!.name).toBe('Anonymous');
    expect(p.rows[1]!.name).toHaveLength(40);
  });
  it('file names carry the date', () => {
    expect(exportFileName('csv', new Date('2026-11-21T23:59:00Z'))).toBe('dont-blink-results-2026-11-21.csv');
    expect(exportFileName('json', new Date('2026-11-21T23:59:00Z'))).toBe('dont-blink-results-2026-11-21.json');
  });
});

describe('search and sort', () => {
  const ts = (d: number) => new Date(2026, 10, d, 12, 0, 0).getTime();
  const rows = [
    R('aaa-111', 'Ada Lovelace', 45_000, ts(20)),
    R('bbb-222', 'Bo', 12_000, ts(21)),
    R('ccc-333', 'ada', 90_000, ts(21)),
    R('ddd-444', 'Cy', 61_000, ts(22)),
  ];
  const ids = (rs: StoredResult[]) => rs.map((r) => r.sessionId);
  it('matches names ignoring case', () => expect(ids(filterResults(rows, 'ADA'))).toEqual(['aaa-111', 'ccc-333']));
  it('matches part of a session id', () => expect(ids(filterResults(rows, 'bbb'))).toEqual(['bbb-222']));
  it('matches a date written as in the table', () => {
    expect(localStamp(ts(21))).toBe('2026-11-21 12:00');
    expect(ids(filterResults(rows, '2026-11-21'))).toEqual(['bbb-222', 'ccc-333']);
    expect(ids(filterResults(rows, '2026-11'))).toHaveLength(4);
  });
  it('words are combined with AND', () => expect(ids(filterResults(rows, 'ada 2026-11-21'))).toEqual(['ccc-333']));
  it('>30 and <20 filter by survival seconds', () => {
    expect(ids(filterResults(rows, '>60'))).toEqual(['ccc-333', 'ddd-444']);
    expect(ids(filterResults(rows, '<20'))).toEqual(['bbb-222']);
    expect(ids(filterResults(rows, '>40 <50'))).toEqual(['aaa-111']);
  });
  it('an empty search returns everything, a search with no match returns nothing', () => {
    expect(filterResults(rows, '   ')).toHaveLength(4);
    expect(filterResults(rows, 'zzz')).toEqual([]);
  });
  it('sorts by time, name and date in both directions, and does not change the input', () => {
    const copy = [...rows];
    expect(ids(sortResults(rows, 'time', 'desc'))).toEqual(['ccc-333', 'ddd-444', 'aaa-111', 'bbb-222']);
    expect(ids(sortResults(rows, 'time', 'asc'))).toEqual(['bbb-222', 'aaa-111', 'ddd-444', 'ccc-333']);
    expect(ids(sortResults(rows, 'name', 'asc'))).toEqual(['ccc-333', 'aaa-111', 'bbb-222', 'ddd-444']);
    expect(ids(sortResults(rows, 'date', 'desc'))).toEqual(['ddd-444', 'bbb-222', 'ccc-333', 'aaa-111']);
    expect(rows).toEqual(copy);
  });
  it('queryResults filters and then sorts', () => {
    expect(ids(queryResults(rows, { text: 'ada', sortKey: 'time', dir: 'asc' }))).toEqual(['aaa-111', 'ccc-333']);
  });
});
