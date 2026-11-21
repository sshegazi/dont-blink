import { game } from '../../game';
import { useGame } from '../hooks/useGame';
import { DEFAULT_SETTINGS } from '../../core/config';

/** Always-available player options: reduced effects, volume, full screen. */
export function OptionsBar() {
  const { reducedEffects, volume } = useGame(game);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen();
  };
  return (
    <div className="options" role="group" aria-label="Options">
      <label>
        <input type="checkbox" checked={reducedEffects} onChange={(e) => game.setReducedEffects(e.target.checked)} />
        reduce effects
      </label>
      <label>
        volume
        <input
          type="range" min={0} max={DEFAULT_SETTINGS.audio.maxVolume} step={0.05}
          value={volume} onChange={(e) => game.setVolume(Number(e.target.value))}
        />
      </label>
      <button type="button" onClick={toggleFullscreen}>full screen</button>
    </div>
  );
}
