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
import { KnowledgePanel } from './ui/controlCenter/KnowledgePanel';
import { DirectorPanel } from './ui/controlCenter/DirectorPanel';
import { HorrorPanel } from './ui/controlCenter/HorrorPanel';
import { OrchestratorPanel } from './ui/controlCenter/OrchestratorPanel';
import { PerformancePanel } from './ui/controlCenter/PerformancePanel';
import { LiveRunPanel } from './ui/controlCenter/LiveRunPanel';
import { HorrorLayer } from './ui/components/HorrorLayer';
import './ui/sceneAssets'; // start preloading the monster art and sounds at app start

/** Tiny hash router: "#/control" opens the AI Control Center, anything else is the player view. */
function useRoute(): string {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash.startsWith('#/control') ? 'control' : 'player';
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

function ControlCenterView() {
  return (
    <main className="cc">
      <header className="cc-head">
        <h1 className="section-title">AI Control Center</h1>
        <a className="btn btn-quiet" href="#/">Back to the experiment</a>
      </header>
      <h2 className="cc-section">Live run</h2>
      <LiveRunPanel />
      <h2 className="cc-section">Orchestrator: agents, coordination and run lifecycle</h2>
      <OrchestratorPanel />
      <h2 className="cc-section">Game Director: Minimax, Alpha-Beta and belief</h2>
      <DirectorPanel />
      <h2 className="cc-section">Knowledge-Based Agent</h2>
      <KnowledgePanel />
      <h2 className="cc-section">Horror Agent: execution and safety</h2>
      <HorrorPanel />
      <h2 className="cc-section">Performance Agent: results and the player-performance model</h2>
      <PerformancePanel />
      <p className="muted">Admin Mode and the demo simulation arrive in later phases.</p>
    </main>
  );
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
    </nav>
  );
}

export function App() {
  const route = useRoute();
  const { phase, reducedEffects } = useGame(game);
  useEffect(() => {
    document.documentElement.dataset.effects = reducedEffects ? 'reduced' : 'full';
  }, [reducedEffects]);
  return (
    <>
      <Scene />
      {route === 'control' ? <ControlCenterView /> : <PlayerView phase={phase} />}
      <HorrorLayer />
      <OptionsBar />
      <DevNav phase={phase} />
    </>
  );
}
