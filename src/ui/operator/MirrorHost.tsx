import { createPortal } from 'react-dom';
import { useEffect } from 'react';
import { game } from '../../game';
import { useGame } from '../hooks/useGame';
import { OperatorConsole } from './OperatorConsole';
import { MirroredContext } from './OperatorContext';
import { mirror } from './mirror';
import { useMirror } from './useMirror';

/** Draws the operator console into the second-screen window while it is open. Rendered once, by App. */
export function MirrorHost() {
  const { root } = useMirror();
  const { reducedEffects } = useGame(game);
  useEffect(() => {
    const w = mirror.window;
    if (w) w.document.documentElement.dataset.effects = reducedEffects ? 'reduced' : 'full';
  }, [reducedEffects, root]);
  if (!root) return null;
  return createPortal(
    <MirroredContext.Provider value={true}><OperatorConsole /></MirroredContext.Provider>,
    root,
  );
}
