import { useState } from 'react';
import { useDirector } from '../hooks/useDirector';
import { formatTime } from '../format';
import { EVENT_FRAMES } from '../../ai/kb/eventFrames';
import { planDecision, type PlanResult } from '../../ai/search/plan';
import { STRAIN_STATES, MODEL_TABLES, type Belief } from '../../ai/belief/strainBelief';
import { DEFAULT_PARAMS, WAIT } from '../../ai/search/directorModel';
import type { TreeNode } from '../../ai/search/minimax';

const name = (id: string) => (id === WAIT ? 'WAIT' : EVENT_FRAMES.find((f) => f.id === id)?.name ?? id);
const num = (x: number) => (x === Infinity ? '+inf' : x === -Infinity ? '-inf' : x.toFixed(2));
const pct = (x: number) => `${Math.round(x * 100)}%`;

const PRESETS: Record<string, Belief> = {
  'steady player': [0.8, 0.18, 0.02],
  'strained player': [0.15, 0.7, 0.15],
  'fraying player': [0.05, 0.25, 0.7],
};
const THREATS = ['CALM', 'UNEASY', 'DANGER', 'CRITICAL'];

function BeliefBars({ belief }: { belief: Belief }) {
  return (
    <div className="bars">
      {STRAIN_STATES.map((s, i) => (
        <div className="bar-row" key={s}>
          <span className="bar-label">{s.toLowerCase()}</span>
          <span className="bar"><span className="bar-fill" style={{ width: pct(belief[i]!) }} /></span>
          <span className="bar-num">{pct(belief[i]!)}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * One node of the search tree. Each line is the move that led to the node, labelled by WHO made it
 * (the parent's side). Pruned nodes were never searched: the point of Alpha-Beta.
 */
function Node({ n, depth, actor }: { n: TreeNode; depth: number; actor: 'MAX' | 'MIN' | null }) {
  const [open, setOpen] = useState(depth < 2);
  const has = n.children.length > 0;
  const who = actor === 'MAX' ? 'Director plays' : 'Player responds';
  const text = n.pruned
    ? <span className="pruned">✂ {actor === 'MIN' ? 'Player responds' : 'Director plays'} {name(n.action)}: pruned, never searched</span>
    : (
      <>
        {actor === null
          ? <strong>Root: the Director is to move</strong>
          : <><span className={actor === 'MAX' ? 'ok' : 'warn-text'}>{who}</span> <strong>{name(n.action)}</strong></>}{' '}
        <span className="muted">value {n.value === null ? '?' : num(n.value)} · window [{num(n.alpha)}, {num(n.beta)}]</span>
        {n.cutoff && <span className="pruned"> ✂ cut off here</span>}
      </>
    );
  return (
    <li>
      {has ? <button className="linkish" onClick={() => setOpen(!open)}>{open ? '▾' : '▸'}</button> : <span className="muted">·</span>} {text}
      {has && open && (
        <ul className="tree">
          {n.children.map((c) => <Node key={c.id} n={c} depth={depth + 1} actor={n.side === 'LEAF' ? null : n.side} />)}
        </ul>
      )}
    </li>
  );
}

function PlanView({ plan, title }: { plan: PlanResult; title: string }) {
  const s = plan.stats;
  const saved = s.minimaxNodes ? Math.round((1 - s.alphaBetaNodes / s.minimaxNodes) * 100) : null;
  return (
    <>
      <div className="panel cc-wide">
        <h2 className="panel-title">{title}</h2>
        <p className="explain">{plan.explanation}</p>
      </div>

      <div className="panel">
        <h2 className="panel-title">Root actions (Director's options)</h2>
        <table className="tbl">
          <thead><tr><th>action</th><th>value</th><th></th></tr></thead>
          <tbody>
            {plan.candidates.map((c) => (
              <tr key={c.action} className={c.action === plan.choice ? 'chosen' : c.nearOptimal ? '' : 'muted'}>
                <td>{name(c.action)}{c.action === plan.choice ? '  ← chosen' : ''}</td>
                <td>{c.exact ? c.value.toFixed(2) : `≤ ${c.value.toFixed(2)}`}</td>
                <td>{c.nearOptimal ? 'near-optimal' : c.exact ? '' : 'pruned (bound only)'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">"≤" means a branch was cut off once it could no longer beat the best, so only an upper bound is known.</p>
      </div>

      <div className="panel">
        <h2 className="panel-title">Search effort</h2>
        <dl className="kv">
          <dt>Alpha-Beta (ordered)</dt><dd>{s.alphaBetaNodes.toLocaleString()} nodes, {s.cutoffs.toLocaleString()} cut-offs, {s.ms.toFixed(1)} ms</dd>
          <dt>Alpha-Beta (no ordering)</dt><dd>{s.unorderedNodes === null ? 'not measured' : `${s.unorderedNodes.toLocaleString()} nodes`}</dd>
          <dt>Plain Minimax</dt><dd>{s.minimaxNodes === null ? 'not measured in live play (run the sandbox)' : `${s.minimaxNodes.toLocaleString()} nodes`}</dd>
          <dt>Saved by pruning</dt><dd>{saved === null ? 'n/a' : `${saved}%`}</dd>
          <dt>Same answer as Minimax</dt><dd className={s.verified === false ? 'warn-text' : 'ok'}>{s.verified === null ? 'not checked' : s.verified ? 'yes: same value and same near-optimal set' : 'NO: this is a bug'}</dd>
          <dt>Start pressure</dt><dd>{plan.startStrain.toFixed(2)} (sensitivity {plan.sensitivity.toFixed(2)})</dd>
        </dl>
      </div>

      <div className="panel cc-wide">
        <h2 className="panel-title">Search tree (first 3 plies; click ▸ to open)</h2>
        <p className="muted small">
          The Director (MAX) picks an event; the modeled player (MIN) answers with FOCUS, BRACE or DISTRACT, the worst case for the Director
          and not a prediction. [alpha, beta] is the window at that node; when alpha ≥ beta the rest of the branch cannot matter and is pruned.
          {plan.treeTruncated && ' The tree was truncated to keep the page light.'}
        </p>
        {plan.tree && <ul className="tree root"><Node n={plan.tree} depth={0} actor={null} /></ul>}
      </div>
    </>
  );
}

/** Game Director: belief, search, and the reasoning behind each decision. */
export function DirectorPanel() {
  const d = useDirector();
  const [threat, setThreat] = useState(2);
  const [preset, setPreset] = useState('steady player');
  const [sandbox, setSandbox] = useState<PlanResult | null>(null);

  const run = () => setSandbox(planDecision({
    belief: PRESETS[preset]!, threatRank: threat,
    availableNow: EVENT_FRAMES.filter((f) => f.minThreat <= threat).map((f) => f.id),
    executedAgoMs: {}, rng: Math.random, epsilon: 0.08, verify: true,
  }));

  const shown = sandbox ?? d.latest?.plan ?? null;
  const title = sandbox ? 'Sandbox search (not part of any run)' : d.latest ? `Decision #${d.latest.id} at ${formatTime(d.latest.survivalMs)} (${d.latest.threat?.toLowerCase()})` : '';

  return (
    <section className="cc-grid" aria-label="Game Director">
      <div className="panel">
        <h2 className="panel-title">Belief about the player (HMM)</h2>
        <BeliefBars belief={d.belief} />
        <p className="muted small">
          Hidden state: how strained the player is. Evidence: near-blink episodes seen each round.
          Last observation: {d.latest?.observation ?? 'none yet'}.
        </p>
      </div>

      <div className="panel">
        <h2 className="panel-title">Director status</h2>
        <dl className="kv">
          <dt>Running</dt><dd>{d.active ? 'yes (a run is active)' : 'no (waiting for a run)'}</dd>
          <dt>Next decision in</dt><dd>{d.nextDecisionInMs === null ? '-' : `${(d.nextDecisionInMs / 1000).toFixed(1)} s`}</dd>
          <dt>Decisions this run</dt><dd>{d.decisions.length}</dd>
          <dt>Search</dt><dd>{DEFAULT_PARAMS.depthRounds} rounds ahead, {DEFAULT_PARAMS.roundMs / 1000} s per round, {DEFAULT_PARAMS.depthRounds * 2} plies</dd>
        </dl>
      </div>

      <div className="panel cc-wide">
        <h2 className="panel-title">Sandbox: run the search without playing</h2>
        <div className="sandbox">
          <label>threat level <select value={threat} onChange={(e) => setThreat(Number(e.target.value))}>{THREATS.map((t, i) => <option key={t} value={i}>{t.toLowerCase()}</option>)}</select></label>
          <label>belief <select value={preset} onChange={(e) => setPreset(e.target.value)}>{Object.keys(PRESETS).map((p) => <option key={p}>{p}</option>)}</select></label>
          <button className="devnav-btn" onClick={run}>Run search (also runs plain Minimax to compare)</button>
          {sandbox && <button className="devnav-btn" onClick={() => setSandbox(null)}>Back to live decisions</button>}
        </div>
      </div>

      {shown ? <PlanView plan={shown} title={title} /> : (
        <div className="panel cc-wide"><p className="muted">No decision yet. Start a run (the first decision comes about 3 seconds in), or use the sandbox above.</p></div>
      )}

      <div className="panel cc-wide">
        <h2 className="panel-title">Decision history (this run)</h2>
        <ul className="plain log">
          {[...d.decisions].reverse().map((r) => (
            <li key={r.id}>
              <span className="muted">{formatTime(r.survivalMs)}</span> #{r.id} {r.threat?.toLowerCase()} · saw {r.observation?.toLowerCase() ?? 'nothing yet'} ·{' '}
              <span className={r.plan.choice === WAIT || r.vetoed ? 'muted' : 'ok'}>{name(r.plan.choice)}{r.vetoed ? ' (vetoed)' : ''}</span>
            </li>
          ))}
          {d.decisions.length === 0 && <li className="muted">Nothing yet.</li>}
        </ul>
      </div>

      <div className="panel cc-wide">
        <h2 className="panel-title">Model assumptions (design choices, not measurements)</h2>
        <p className="small">
          Observation likelihoods P(observation | state), rows steady / strained / fraying, columns calm / twitch / flutter:{' '}
          <code>{MODEL_TABLES.OBS.map((r) => `[${r.join(', ')}]`).join(' ')}</code>. Target pressure by threat level:{' '}
          <code>{DEFAULT_PARAMS.targetByRank.join(', ')}</code>. Full detail in docs/search-and-planning.md.
        </p>
      </div>
    </section>
  );
}
