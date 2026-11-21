import { useEffect, useState } from 'react';
import { game } from '../../game';

const STEPS = ['3', '2', '1', 'BEGIN EXPERIMENT'];

export function Countdown() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (step < STEPS.length - 1) setStep(step + 1);
      else game.startRun();
    }, 1000);
    return () => window.clearTimeout(id);
  }, [step]);
  return (
    <main className="stage">
      <p key={step} className={`count${step === STEPS.length - 1 ? ' count-go' : ''}`} aria-live="assertive">
        {STEPS[step]}
      </p>
    </main>
  );
}
