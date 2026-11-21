import { useEffect } from 'react';
import { game } from '../../game';
import { vision } from '../../runtime';
import { useVision } from '../hooks/useVision';
import { CameraPanel } from '../components/CameraPanel';

type CheckState = 'ok' | 'waiting' | 'bad';

export function Calibration() {
  const v = useVision();

  // As soon as the camera is on, start learning this face's open-eye baseline.
  useEffect(() => {
    if (v.camera === 'on' && v.calibration.state === 'idle' && !v.calibrated) vision.startCalibration();
  }, [v.camera, v.calibration.state, v.calibrated]);

  const camOn = v.camera === 'on';
  const lightOk = v.brightness >= 45 && v.brightness <= 215;
  const checks: [string, CheckState][] = [
    ['Camera access', camOn ? 'ok' : 'waiting'],
    ['Face detected', !camOn ? 'waiting' : v.faceFound ? 'ok' : 'bad'],
    ['Both eyes visible', !camOn ? 'waiting' : v.faceFound && !v.offAxis ? 'ok' : 'bad'],
    ['Distance and position', !camOn ? 'waiting' : v.positionOk ? 'ok' : 'bad'],
    ['Lighting acceptable', !camOn ? 'waiting' : lightOk ? 'ok' : 'bad'],
    ['Open-eye baseline captured', v.calibrated ? 'ok' : 'waiting'],
  ];

  const back = () => { vision.stop(); game.go('REGISTRATION'); };

  return (
    <main className="stage stage-wide">
      <h1 className="section-title">Camera calibration</h1>
      <div className="two-col">
        <CameraPanel large />
        <section className="panel" aria-label="Calibration checks">
          {v.camera === 'off' || v.camera === 'error' ? (
            <>
              <h2 className="panel-title">Camera access</h2>
              <p>The experiment needs your webcam to watch your eyes. Video stays on this laptop. Nothing is recorded, saved or uploaded, and the camera switches off when your run ends.</p>
              {v.error && <p className="error" role="alert">{v.error}</p>}
              <div className="actions">
                <button className="btn btn-quiet" onClick={back}>Back</button>
                <button className="btn" onClick={() => void vision.start()}>
                  {v.camera === 'error' ? 'Try again' : 'Enable camera'}
                </button>
                {import.meta.env.DEV && (
                  <button className="btn btn-quiet" onClick={() => game.go('COUNTDOWN')}>Skip camera (dev only)</button>
                )}
              </div>
            </>
          ) : (
            <>
              <h2 className="panel-title">Checks</h2>
              <ul className="checks">
                {checks.map(([label, st]) => (
                  <li key={label}><span className={`check-state check-${st}`}>{st === 'ok' ? 'ok' : st === 'bad' ? 'fix' : 'waiting'}</span>{label}</li>
                ))}
              </ul>
              {v.calibration.state === 'collecting' && (
                <div className="progress" role="progressbar" aria-valuenow={Math.round(v.calibration.progress * 100)}>
                  <span style={{ width: `${v.calibration.progress * 100}%` }} />
                </div>
              )}
              <p className="muted">{v.calibrated ? 'Camera ready.' : v.calibration.hint || 'Look at the camera.'}</p>
              <div className="actions">
                <button className="btn btn-quiet" onClick={back}>Back</button>
                <button className="btn" disabled={!v.calibrated} onClick={() => game.go('COUNTDOWN')}>Start countdown</button>
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
