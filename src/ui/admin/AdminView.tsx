import { useEffect } from 'react';
import { pinGate } from '../../runtime';
import { usePinGate } from '../hooks/useAdmin';
import { PinScreen } from './PinScreen';
import { RunControl } from './RunControl';
import { DemoPanel } from './DemoPanel';
import { PinChange } from './PinChange';
import { ResultsAdmin } from './ResultsAdmin';
import { SettingsAdmin } from './SettingsAdmin';
import { SecondScreenButton } from '../operator/SecondScreenButton';

/**
 * Admin Mode: the operator's tools. Behind a PIN, locks itself after 5 idle minutes.
 * `embedded` is the second-screen window, which has its own tabs and no navigation links.
 */
export function AdminView({ embedded = false }: { embedded?: boolean }) {
  const gate = usePinGate();
  useEffect(() => {
    const id = window.setInterval(() => pinGate.tick(), 1000);
    return () => window.clearInterval(id);
  }, []);
  const touch = () => pinGate.touch();

  return (
    <main className={`cc admin${embedded ? ' admin-embedded' : ''}`} onPointerDownCapture={touch} onKeyDownCapture={touch} onWheelCapture={touch}>
      <header className="cc-head">
        <h1 className="section-title">Admin Mode</h1>
        <div className="admin-head-actions">
          {gate.unlocked && (
            <>
              <span className="muted small">locks itself in {Math.ceil((gate.autoLockInMs ?? 0) / 1000)} s without use</span>
              <button className="btn btn-quiet" onClick={() => pinGate.lock()}>Lock now</button>
            </>
          )}
          {!embedded && <SecondScreenButton />}
          {!embedded && <a className="btn btn-quiet" href="#/control">AI Control Center</a>}
          {!embedded && <a className="btn btn-quiet" href="#/">Back to the experiment</a>}
        </div>
      </header>

      {!gate.unlocked ? <PinScreen /> : (
        <>
          {gate.usingDefaultPin && <p className="banner" role="alert">This laptop still uses the factory PIN. Change it under "Change PIN" below.</p>}
          <div className="cc-grid">
            <RunControl />
            <DemoPanel embedded={embedded} />
            <PinChange />
            <div className="cc-wide"><ResultsAdmin /></div>
            <div className="cc-wide"><SettingsAdmin /></div>
          </div>
        </>
      )}
    </main>
  );
}
