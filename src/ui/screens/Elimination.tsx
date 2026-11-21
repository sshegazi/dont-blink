import { useEffect } from 'react';
import { game } from '../../game';
import { useGame } from '../hooks/useGame';
import { formatTime } from '../format';

export function Elimination() {
  const { survivalMs } = useGame(game);
  useEffect(() => {
    const id = window.setTimeout(() => game.go('RESULT'), 4000);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <main className="stage elim">
      <h1 className="elim-title">YOU BLINKED.</h1>
      <p className="elim-time">Your survival time: {formatTime(survivalMs)}</p>
    </main>
  );
}
