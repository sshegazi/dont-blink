import { useEffect, useState } from 'react';
import { game } from '../../game';
import { useSceneAssets } from '../sceneAssets';

const STEPS = ['3', '2', '1', 'BEGIN EXPERIMENT'];

export function Countdown() {
  const [step, setStep] = useState(0);
  const assets = useSceneAssets();
  // The timer may only start once the room, both poses and the sounds are loaded.
  const ready = assets.status !== 'loading';
  useEffect(() => {
    if (step === STEPS.length - 1 && !ready) return;
    const id = window.setTimeout(() => {
      if (step < STEPS.length - 1) setStep(step + 1);
      else game.startRun();
    }, 1000);
    return () => window.clearTimeout(id);
  }, [step, ready]);
  return (
    <main className="stage">
      <p key={step} className={`count${step === STEPS.length - 1 ? ' count-go' : ''}`} aria-live="assertive">
        {step === STEPS.length - 1 && !ready ? 'Preparing the room...' : STEPS[step]}
      </p>
      {assets.status === 'error' && <p className="muted">Some room files could not be loaded ({assets.error}). The experiment still runs.</p>}
    </main>
  );
}
