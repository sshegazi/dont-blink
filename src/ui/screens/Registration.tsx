import { useState, type FormEvent } from 'react';
import { game } from '../../game';
import { useGame } from '../hooks/useGame';

const MAX_NAME = 24;

export function Registration() {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { notice } = useGame(game);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return; // blocks accidental double submission
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean) return setError('Enter a name to continue.');
    if (clean.length > MAX_NAME) return setError(`Keep it under ${MAX_NAME + 1} characters.`);
    setBusy(true);
    game.clearNotice();
    game.setParticipant(clean);
    game.go('CALIBRATION');
  }

  return (
    <main className="stage stage-wide">
      <h1 className="section-title">Subject registration</h1>
      {notice && <p className="banner" role="status">{notice}</p>}
      <div className="two-col">
        <form className="panel" onSubmit={submit} noValidate>
          <label htmlFor="name" className="panel-title">Your name</label>
          <input
            id="name" className="field" value={name} autoFocus autoComplete="off"
            maxLength={MAX_NAME + 10} aria-invalid={error !== ''} aria-describedby="name-error"
            onChange={(e) => { setName(e.target.value); setError(''); }}
          />
          <p id="name-error" className="error" role="alert">{error}</p>
          <button className="btn" type="submit" disabled={busy}>Continue</button>
        </form>
        <section className="panel" aria-label="Instructions">
          <h2 className="panel-title">Instructions</h2>
          <ol className="rules">
            <li>Sit about an arm's length from the screen, facing the camera.</li>
            <li>Keep your eyes open. The first confirmed blink ends the experiment.</li>
            <li>Wear headphones. The sound is part of the experiment.</li>
            <li>Your camera is read on this laptop only. Nothing is recorded or uploaded.</li>
          </ol>
          <p className="warn">Contains sudden loud sounds, flashing lights and unsettling imagery. Sensitive to flashing light? Tick "reduce effects" (top right) before you start.</p>
        </section>
      </div>
    </main>
  );
}
