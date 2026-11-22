import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { performanceAgent } from '../../runtime';
import { usePerformance } from '../hooks/usePerformance';
import { formatTime } from '../format';
import { downloadText } from './download';
import { exportFileName, parseImport, toCsv, toJson, type ParsedImport } from '../../admin/exportData';
import { localStamp, queryResults, type SortDir, type SortKey } from '../../admin/resultsQuery';

const SHOW_MAX = 200;

export function ResultsAdmin() {
  const perf = usePerformance();
  const [text, setText] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [dir, setDir] = useState<SortDir>('desc');
  const [deleting, setDeleting] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [typed, setTyped] = useState('');
  const [pending, setPending] = useState<{ name: string; parsed: ParsedImport } | null>(null);
  const [note, setNote] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const bestIds = useMemo(() => new Set(perf.board.map((b) => b.bestSessionId)), [perf.board]);
  const rows = useMemo(() => queryResults(perf.all, { text, sortKey, dir }), [perf.all, text, sortKey, dir]);
  const shown = rows.slice(0, SHOW_MAX);

  const sortBy = (k: SortKey) => {
    if (k === sortKey) setDir(dir === 'asc' ? 'desc' : 'asc');
    else { setSortKey(k); setDir(k === 'name' ? 'asc' : 'desc'); }
  };
  const arrow = (k: SortKey) => (k === sortKey ? (dir === 'asc' ? ' ▲' : ' ▼') : '');

  const exportAs = (kind: 'csv' | 'json') => (e: { currentTarget: HTMLElement }) => {
    const now = new Date();
    const doc = e.currentTarget.ownerDocument;
    if (kind === 'csv') downloadText(doc, exportFileName('csv', now), 'text/csv', toCsv(perf.all));
    else downloadText(doc, exportFileName('json', now), 'application/json', toJson(perf.all, now));
    setNote(`Exported ${perf.all.length} results.`);
  };

  const pickFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNote('');
    if (file.size > 5_000_000) { setPending({ name: file.name, parsed: { rows: [], rejected: [], error: 'That file is larger than 5 MB, so it is not a results backup.' } }); return; }
    setPending({ name: file.name, parsed: parseImport(await file.text()) });
  };
  const confirmImport = async () => {
    if (!pending) return;
    const out = await performanceAgent.importResults(pending.parsed.rows);
    setNote(`Imported ${out.added} results. ${out.duplicates} were already here and were left alone.`);
    setPending(null);
  };

  const confirmDelete = async (id: string) => {
    await performanceAgent.deleteResult(id);
    setDeleting(null);
    setNote('Result deleted.');
  };
  const confirmClear = async () => {
    await performanceAgent.clearAll();
    setClearing(false); setTyped('');
    setNote('All results deleted.');
  };

  return (
    <section className="panel" aria-label="Results">
      <h2 className="panel-title">Results ({perf.summary.runs} attempts, {perf.summary.participants} participants)</h2>
      <p className="muted small">
        Stored on this laptop only ({perf.storage === 'indexeddb' ? 'browser database' : perf.storage === 'memory' ? 'memory only: lost on reload' : 'loading'}).
        Each result is a name, a time, a date and a session id. No images.
      </p>
      {perf.error && <p className="banner" role="alert">{perf.error}</p>}

      <div className="admin-toolbar">
        <input
          className="field admin-search" type="search" placeholder="Search name, date (2026-11-21), session id, or >30 / <10 seconds"
          aria-label="Search results" value={text} onChange={(e) => setText(e.target.value)}
        />
        <button className="btn btn-quiet" onClick={exportAs('csv')} disabled={perf.all.length === 0}>Export CSV</button>
        <button className="btn btn-quiet" onClick={exportAs('json')} disabled={perf.all.length === 0}>Export JSON</button>
        <button className="btn btn-quiet" onClick={() => fileInput.current?.click()}>Import JSON...</button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={pickFile} />
      </div>
      <p className="muted small">CSV opens in Excel. JSON is the backup format and can be imported again. Exports always contain every result, not only the ones shown.</p>

      {pending && (
        <div className="admin-confirm" role="group" aria-label="Import preview">
          {pending.parsed.error ? <p className="error">{pending.parsed.error}</p> : (
            <>
              <p><b>{pending.name}</b>: {pending.parsed.rows.length} results can be imported
                {pending.parsed.rejected.length > 0 && <>, {pending.parsed.rejected.length} rows are not valid and will be skipped</>}.
                Results whose session id is already here are left alone.</p>
              {pending.parsed.rejected.length > 0 && (
                <ul className="plain small">{pending.parsed.rejected.slice(0, 5).map((r) => <li key={r.index}>row {r.index + 1}: {r.reason}</li>)}</ul>
              )}
            </>
          )}
          <div className="admin-actions">
            {!pending.parsed.error && pending.parsed.rows.length > 0 && <button className="btn" onClick={confirmImport}>Add {pending.parsed.rows.length} results</button>}
            <button className="btn btn-quiet" onClick={() => setPending(null)}>{pending.parsed.error ? 'Close' : 'Cancel'}</button>
          </div>
        </div>
      )}

      <p className="ok" role="status">{note}</p>

      {perf.all.length === 0 ? <p className="muted">No results stored yet.</p> : (
        <>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th><button className="linkish" onClick={() => sortBy('name')}>Name{arrow('name')}</button></th>
                  <th><button className="linkish" onClick={() => sortBy('time')}>Survival{arrow('time')}</button></th>
                  <th><button className="linkish" onClick={() => sortBy('date')}>Ended{arrow('date')}</button></th>
                  <th>Session</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.sessionId}>
                    <td>{r.name}{bestIds.has(r.sessionId) && <span className="admin-best" title="This is the best attempt shown on the leaderboard"> best</span>}</td>
                    <td>{formatTime(r.survivalMs)}</td>
                    <td>{localStamp(r.timestamp)}</td>
                    <td className="muted">{r.sessionId.slice(0, 8)}</td>
                    <td className="admin-row-actions">
                      {deleting === r.sessionId ? (
                        <>
                          <button className="linkish warn-text" onClick={() => confirmDelete(r.sessionId)}>delete {r.name}?</button>{' '}
                          <button className="linkish" onClick={() => setDeleting(null)}>keep</button>
                        </>
                      ) : <button className="linkish" onClick={() => setDeleting(r.sessionId)}>delete</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            {rows.length === 0 ? 'No result matches that search.' : rows.length > SHOW_MAX ? `Showing the first ${SHOW_MAX} of ${rows.length}. Narrow the search to see the rest.` : `${rows.length} shown.`}
          </p>

          {!clearing ? (
            <button className="btn btn-quiet admin-danger" onClick={() => setClearing(true)}>Delete all results...</button>
          ) : (
            <div className="admin-confirm admin-confirm-danger" role="group" aria-label="Delete all results">
              <p>This permanently erases all <b>{perf.all.length}</b> results on this laptop and cannot be undone. Export a backup first if you might want them.</p>
              <label>Type DELETE to confirm
                <input className="field admin-confirm-input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
              </label>
              <div className="admin-actions">
                <button className="btn" disabled={typed !== 'DELETE'} onClick={confirmClear}>Delete everything</button>
                <button className="btn btn-quiet" onClick={() => { setClearing(false); setTyped(''); }}>Cancel</button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
