import { useState, type FormEvent } from 'react';
import { pinGate } from '../../runtime';
import { usePinGate } from '../hooks/useAdmin';
import { FREE_ATTEMPTS } from '../../admin/pinGate';

export function PinScreen() {
  const gate = usePinGate();
  const [pin, setPin] = useState('');
  const [message, setMessage] = useState('');
  const locked = gate.lockedForMs > 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const result = pinGate.tryUnlock(pin);
    setPin('');
    if (result === 'wrong') {
      const left = FREE_ATTEMPTS - pinGate.getSnapshot().failures;
      setMessage(left > 0 ? `That PIN is not right. ${left} ${left === 1 ? 'try' : 'tries'} left before a short lock.` : 'That PIN is not right.');
    } else setMessage('');
  };

  return (
    <section className="panel admin-pin" aria-label="Admin sign-in">
      <h2 className="panel-title">Admin Mode</h2>
      <form onSubmit={submit}>
        <label className="admin-label" htmlFor="admin-pin">PIN</label>
        <input
          id="admin-pin" className="field" type="password" inputMode="numeric" autoComplete="off"
          maxLength={8} value={pin} disabled={locked} autoFocus
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
        />
        <p className="error" role="alert">
          {locked ? `Locked after too many wrong tries. Try again in ${Math.ceil(gate.lockedForMs / 1000)} s.` : message}
        </p>
        <button className="btn" type="submit" disabled={locked || pin.length < 4}>Unlock</button>
      </form>
    </section>
  );
}
