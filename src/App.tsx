import { useEffect, useState } from 'react';
import { game } from './game';
import { useGame } from './ui/hooks/useGame';
import { TRANSITIONS } from './core/stateMachine';
import type { GamePhase } from './core/events';
import { Scene } from './ui/components/Scene';
import { OptionsBar } from './ui/components/OptionsBar';
import { Welcome } from './ui/screens/Welcome';
import { Registration } from './ui/screens/Registration';
import { Calibration } from './ui/screens/Calibration';
import { Countdown } from './ui/screens/Countdown';
import { Game } from './ui/screens/Game';
import { Elimination } from './ui/screens/Elimination';
import { Result } from './ui/screens/Result';
import { ControlCenterView } from './ui/controlCenter/ControlCenter';
import { AdminView } from './ui/admin/AdminView';
import { MirrorHost } from './ui/operator/MirrorHost';
import { mirror } from './ui/operator/mirror';
import { useDemo, useTestingMode } from './ui/hooks/useAdmin';
import { HorrorLayer } from './ui/components/HorrorLayer';
import './ui/sceneAssets'; // start preloading the monster art and sounds at app start

type Route = 'player' | 'control' | 'admin';

/** Tiny hash router: "#/control" is the AI Control Center, "#/admin" is Admin Mode, anything else the player view. */
function useRoute(): Route {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash.startsWith('#/control') ? 'control' : hash.startsWith('#/admin') ? 'admin' : 'player';
}

function PlayerView({ phase }: { phase: GamePhase }) {
  switch (phase) {
    case 'WELCOME': return <Welcome />;
    case 'REGISTRATION': return <Registration />;
    case 'CALIBRATION': return <Calibration />;
    case 'COUNTDOWN': return <Countdown />;
    case 'ACTIVE': return <Game />;
    case 'ELIMINATED': return <Elimination />;
    case 'RESULT': return <Result />;
  }
}

/** Development helper: step through the legal phases. Hidden in production builds. */
function DevNav({ phase }: { phase: GamePhase }) {
  if (!import.meta.env.DEV) return null;
  return (
    <nav className="devnav" aria-label="Development navigation">
      <span className="devnav-phase">phase: {phase.toLowerCase()}</span>
      {TRANSITIONS[phase].map((next) => (
        <button key={next} className="devnav-btn" onClick={() => game.go(next)}>to {next.toLowerCase()}</button>
      ))}
      <a className="devnav-btn" href="#/control">control center</a>
      <a className="devnav-btn" href="#/admin">admin</a>
    </nav>
  );
}

/** Always visible while testing mode or demo mode is on, so a forgotten switch cannot silently drop a day of results. */
function TestBadge() {
  const testing = useTestingMode();
  const { active } = useDemo();
  if (active) return <div className="test-badge test-badge-demo" role="status">SIMULATED PARTICIPANT: demo, results are not saved</div>;
  return testing ? <div className="test-badge" role="status">TEST MODE: results are not saved</div> : null;
}

export function App() {
  const route = useRoute();
  const { phase, reducedEffects } = useGame(game);
  useEffect(() => {
    document.documentElement.dataset.effects = reducedEffects ? 'reduced' : 'full';
  }, [reducedEffects]);
  // Operator shortcut: Ctrl+Alt+Shift+O opens the second-screen console without any button on the visitors' screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.altKey && e.shiftKey && e.code === 'KeyO' && !e.getModifierState('AltGraph')) { e.preventDefault(); mirror.open(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      <Scene />
      {route === 'control' ? <ControlCenterView /> : route === 'admin' ? <AdminView /> : <PlayerView phase={phase} />}
      <HorrorLayer />
      <OptionsBar />
      <DevNav phase={phase} />
      <TestBadge />
      <MirrorHost />
    </>
  );
}
