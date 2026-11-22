import { useEffect, useMemo, useState } from 'react';
import { game } from '../../game';
import { settings } from '../../runtime';
import { useGame } from '../hooks/useGame';
import { useSettingsVersion } from '../hooks/useAdmin';
import { FIELDS, type FieldSpec } from '../../admin/settingsSpec';
import { validate, type Errors, type Values } from '../../admin/settingsStore';

const toDraft = (v: Values): Record<string, string> => Object.fromEntries(Object.entries(v).map(([k, n]) => [k, String(n)]));
const parse = (d: Record<string, string>): Values => Object.fromEntries(Object.entries(d).map(([k, s]) => [k, s.trim() === '' ? NaN : Number(s)]));

const groups = (): [string, FieldSpec[]][] => {
  const m = new Map<string, FieldSpec[]>();
  for (const f of FIELDS) m.set(f.group, [...(m.get(f.group) ?? []), f]);
  return [...m.entries()];
};

export function SettingsAdmin() {
  const version = useSettingsVersion();
  const { phase } = useGame(game);
  const running = phase === 'ACTIVE';
  const [draft, setDraft] = useState(() => toDraft(settings.values()));
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const live = settings.values();
  const factory = settings.factoryValues();
  const modified = useMemo(() => new Set(settings.modified()), [version]); // eslint-disable-line react-hooks/exhaustive-deps
  // Follow the live values when THEY change (after Save, Reset, or a change from another view). Toggling
  // testing mode or typing in a field does not change them, so it never throws away what is being typed.
  const liveKey = JSON.stringify(live);
  useEffect(() => { setDraft(toDraft(settings.values())); }, [liveKey]);

  const values = parse(draft);
  const errors = useMemo(() => ({ ...validate(values), ...serverErrors }), [draft, serverErrors]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = FIELDS.some((f) => values[f.id] !== live[f.id]);
  const hasErrors = Object.keys(errors).length > 0;

  const apply = () => {
    const r = settings.apply(values);
    if (r.ok) { setServerErrors({}); setMessage({ ok: true, text: 'Saved and applied.' }); }
    else if (r.reason === 'run_active') setMessage({ ok: false, text: 'A run is in progress. Settings are locked until it ends.' });
    else { setServerErrors(r.errors); setMessage({ ok: false, text: 'Some values are not allowed. Fix the marked fields.' }); }
  };
  const reset = () => {
    const r = settings.resetAll();
    setConfirmReset(false);
    setMessage(r.ok ? { ok: true, text: 'Back to the factory settings.' } : { ok: false, text: 'A run is in progress. Settings are locked until it ends.' });
  };

  return (
    <section className="panel" aria-label="Settings">
      <h2 className="panel-title">Settings</h2>
      <p className="muted small">
        Changes are saved on this laptop and used from then on. Each setting says when it starts to matter.
        The flash rate can be lowered but never raised above 3 per second.
      </p>
      {running && <p className="banner" role="status">A run is in progress. Settings are locked until it ends.</p>}

      {groups().map(([group, fields]) => (
        <fieldset key={group} className="admin-group" disabled={running}>
          <legend>{group}</legend>
          {fields.map((f) => (
            <div key={f.id} className={`admin-setting${errors[f.id] ? ' bad' : ''}`}>
              <label htmlFor={`set-${f.id}`}>
                {f.label}{modified.has(f.id) && <span className="admin-modified" title={`Factory value: ${factory[f.id]}`}> changed</span>}
              </label>
              <div className="admin-input">
                <input
                  id={`set-${f.id}`} className="field" type="number" inputMode="decimal"
                  min={f.min} max={f.max} step={f.step} value={draft[f.id] ?? ''}
                  onChange={(e) => { setDraft({ ...draft, [f.id]: e.target.value }); setServerErrors({}); setMessage(null); }}
                />
                <span className="muted">{f.unit}</span>
                <span className="admin-applies">{f.applies === 'now' ? 'applies now' : `from the ${f.applies}`}</span>
              </div>
              <p className="muted small">{f.help} Allowed {f.min} to {f.max}; factory {factory[f.id]}.</p>
              {errors[f.id] && <p className="error" role="alert">{errors[f.id]}</p>}
            </div>
          ))}
        </fieldset>
      ))}

      <p className={message?.ok ? 'ok' : 'error'} role="status">{message?.text ?? ''}</p>
      <div className="admin-actions">
        <button className="btn" onClick={apply} disabled={running || !dirty || hasErrors}>Save and apply</button>
        <button className="btn btn-quiet" onClick={() => { setDraft(toDraft(live)); setServerErrors({}); setMessage(null); }} disabled={!dirty}>Discard edits</button>
        {!confirmReset ? (
          <button className="btn btn-quiet" onClick={() => setConfirmReset(true)} disabled={running || modified.size === 0}>Reset all to factory...</button>
        ) : (
          <>
            <span className="warn-text">Reset every setting above to its factory value?</span>
            <button className="btn" onClick={reset}>Yes, reset</button>
            <button className="btn btn-quiet" onClick={() => setConfirmReset(false)}>No</button>
          </>
        )}
      </div>
    </section>
  );
}
