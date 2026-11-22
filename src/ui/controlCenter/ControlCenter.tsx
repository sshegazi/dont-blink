import { KnowledgePanel } from './KnowledgePanel';
import { DirectorPanel } from './DirectorPanel';
import { HorrorPanel } from './HorrorPanel';
import { OrchestratorPanel } from './OrchestratorPanel';
import { PerformancePanel } from './PerformancePanel';
import { LiveRunPanel } from './LiveRunPanel';
import { SecondScreenButton } from '../operator/SecondScreenButton';

/** All Control Center sections. Used by the Control Center page and by the second-screen window. */
export function ControlCenterSections() {
  return (
    <>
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
    </>
  );
}

export function ControlCenterView() {
  return (
    <main className="cc">
      <header className="cc-head">
        <h1 className="section-title">AI Control Center</h1>
        <div className="admin-head-actions">
          <SecondScreenButton />
          <a className="btn btn-quiet" href="#/admin">Admin Mode</a>
          <a className="btn btn-quiet" href="#/">Back to the experiment</a>
        </div>
      </header>
      <ControlCenterSections />
      <p className="muted">The demo simulation arrives in a later phase.</p>
    </main>
  );
}
