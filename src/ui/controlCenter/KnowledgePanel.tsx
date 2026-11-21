import { useState } from 'react';
import { useKnowledge } from '../hooks/useKnowledge';
import { formatTime } from '../format';
import { knowledge } from '../../runtime';
import { EVENT_FRAMES } from '../../ai/kb/eventFrames';
import type { WhyNode } from '../../ai/kb/kb';

const REASON_TEXT: Record<string, string> = {
  cooldown: 'cooldown still running',
  busy: 'another event is running',
  threat_too_low: 'threat level too low',
};

function Why({ node, depth = 0 }: { node: WhyNode; depth?: number }) {
  return (
    <div className="why" style={{ marginLeft: depth * 14 }}>
      <span className={node.origin === 'base' ? 'muted' : 'ok'}>{node.fact}</span>
      {node.rule && <span className="muted"> ← rule {node.rule}</span>}
      {node.because.map((b) => <Why key={b.fact} node={b} depth={depth + 1} />)}
    </div>
  );
}

/** Knowledge-Based Agent, as the professor sees it: state, derived conclusions, facts, rules, log. */
export function KnowledgePanel() {
  const k = useKnowledge();
  const [open, setOpen] = useState<string | null>(null);
  const name = (id: string) => EVENT_FRAMES.find((f) => f.id === id)?.name ?? id;
  const derived = k.facts.filter((f) => f.origin === 'derived');

  return (
    <section className="cc-grid" aria-label="Knowledge-Based Agent">
      <div className="panel">
        <h2 className="panel-title">Current state (derived by inference)</h2>
        <dl className="kv">
          <dt>Phase</dt><dd>{k.phase.toLowerCase()}</dd>
          <dt>Survival</dt><dd>{formatTime(k.survivalMs)}</dd>
          <dt>Threat level</dt><dd className="ok">{k.threat.toLowerCase()}</dd>
          <dt>Player state</dt><dd>{k.playerState} ({k.strainSigns} near-blink signs, 10 s)</dd>
          <dt>Actions requested</dt><dd>{k.actions.length ? k.actions.join(', ') : 'none'}</dd>
          <dt>Re-evaluation needed</dt><dd>{k.needs.length ? k.needs.join(', ') : 'no'}</dd>
          <dt>Inference runs</dt><dd>{k.inferences}</dd>
        </dl>
      </div>

      <div className="panel">
        <h2 className="panel-title">Horror actions ({k.available.length} available)</h2>
        <ul className="plain">
          {k.available.map((e) => <li key={e} className="ok">{name(e)}</li>)}
          {k.unavailable.map((u) => (
            <li key={u.event + u.reason} className="muted">{name(u.event)}: {REASON_TEXT[u.reason] ?? u.reason}</li>
          ))}
        </ul>
      </div>

      <div className="panel cc-wide">
        <h2 className="panel-title">Inference log</h2>
        <ul className="plain log">
          {[...k.log].reverse().slice(0, 40).map((l) => (
            <li key={l.id} className={l.kind === 'derived' ? 'ok' : l.kind === 'retracted' ? 'warn-text' : 'muted'}>
              <span className="muted">{formatTime(l.survivalMs)}</span> {l.kind}: {l.text}
            </li>
          ))}
          {k.log.length === 0 && <li className="muted">Nothing yet.</li>}
        </ul>
      </div>

      <div className="panel cc-wide">
        <h2 className="panel-title">Derived facts (click one to see why it holds)</h2>
        <ul className="plain">
          {derived.map((f) => (
            <li key={f.key}>
              <button className="linkish" onClick={() => setOpen(open === f.key ? null : f.key)}>{f.key}</button>
              {open === f.key && (() => { const w = knowledge.base.why(f.key); return w ? <Why node={w} /> : null; })()}
            </li>
          ))}
          {derived.length === 0 && <li className="muted">None.</li>}
        </ul>
      </div>

      <div className="panel cc-wide">
        <h2 className="panel-title">Rule base ({k.rules.length} rules)</h2>
        <ul className="plain rules-list">
          {k.rules.map((r) => (
            <li key={r.id}>
              <strong>{r.id}</strong> <span className="muted">(stratum {r.stratum})</span>
              <div>{r.description}</div>
              <code>{r.text}</code>
            </li>
          ))}
        </ul>
      </div>

      <div className="panel cc-wide">
        <h2 className="panel-title">All facts ({k.facts.length})</h2>
        <p className="facts">{k.facts.map((f) => f.key).join('   ')}</p>
      </div>
    </section>
  );
}
