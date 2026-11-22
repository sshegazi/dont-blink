import { useState, type FormEvent } from 'react';
import { pinGate } from '../../runtime';
import { usePinGate } from '../hooks/useAdmin';
import { PIN_PATTERN, type ChangePinResult } from '../../admin/pinGate';

const TEXT: Record<ChangePinResult, string> = {
  ok: 'PIN changed.',
  wrong_current: 'The current PIN is not right.',
  invalid: 'The new PIN must be 4 to 8 digits.',
  locked: 'Too many wrong tries. Wait for the lock to end.',
  not_unlocked: 'Admin Mode is locked.',
};

export function PinChange() {
  const gate = usePinGate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (next !== again) { setMessage({ ok: false, text: 'The two new PINs are different.' }); return; }
    const r = pinGate.changePin(current, next);
    setMessage({ ok: r === 'ok', text: TEXT[r] });
    if (r === 'ok') { setCurrent(''); setNext(''); setAgain(''); }
  };
  const digits = (set: (v: string) => void) => (e: { target: { value: string } }) => set(e.target.value.replace(/\D/g, ''));

  return (
    <section className="panel" aria-label="Change PIN">
      <h2 className="panel-title">Change PIN</h2>
      {gate.usingDefaultPin && <p className="banner">This is still the factory PIN. Change it before the exhibition.</p>}
      <form className="admin-form" onSubmit={submit}>
        <label>Current PIN<input className="field" type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={current} onChange={digits(setCurrent)} /></label>
        <label>New PIN (4 to 8 digits)<input className="field" type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={next} onChange={digits(setNext)} /></label>
        <label>New PIN again<input className="field" type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={again} onChange={digits(setAgain)} /></label>
        <p className={message?.ok ? 'ok' : 'error'} role="status">{message?.text ?? ''}</p>
        <button className="btn" type="submit" disabled={!PIN_PATTERN.test(current) || !PIN_PATTERN.test(next) || !PIN_PATTERN.test(again)}>Change PIN</button>
      </form>
    </section>
  );
}
