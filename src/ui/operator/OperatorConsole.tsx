import { useState } from 'react';
import { ControlCenterSections } from '../controlCenter/ControlCenter';
import { AdminView } from '../admin/AdminView';

/** What the second-screen window shows: the live Control Center, and Admin Mode behind its PIN. */
export function OperatorConsole() {
  const [tab, setTab] = useState<'control' | 'admin'>('control');
  return (
    <div className="operator">
      <nav className="operator-tabs" aria-label="Operator console">
        <button className={tab === 'control' ? 'active' : ''} onClick={() => setTab('control')}>AI Control Center</button>
        <button className={tab === 'admin' ? 'active' : ''} onClick={() => setTab('admin')}>Admin Mode</button>
      </nav>
      {tab === 'control' ? (
        <main className="cc">
          <header className="cc-head"><h1 className="section-title">AI Control Center</h1></header>
          <ControlCenterSections />
        </main>
      ) : <AdminView embedded />}
    </div>
  );
}
