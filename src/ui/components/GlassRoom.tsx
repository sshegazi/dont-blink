import type { CSSProperties, ReactNode } from 'react';
import type { SceneState, ActiveVisual } from '../../agents/horror/horrorAgent';
import { ART } from '../sceneAssets';

/**
 * The glass room: five 1600×900 layers with the same canvas and origin, stacked in ONE 16:9 box so
 * the door, cart and glass frame never move. The box is letterboxed (never cropped), so the near
 * pane stays visible on any screen. It draws the Horror Agent's state; it decides nothing.
 */
export function GlassRoom({ scene, visuals = [], children, className = '' }: {
  scene: SceneState;
  visuals?: readonly ActiveVisual[];
  children?: ReactNode;
  className?: string;
}) {
  const jolt = visuals.find((v) => v.effect === 'jolt' && v.variant === 'full');
  return (
    <div className={`glass-frame ${className}`}>
      <div className={`glass-room${jolt ? ' glass-jolt' : ''}`} key={jolt?.key ?? 'still'}>
        <img className="gl gl-room" src={ART.room} alt="" draggable={false} />
        <img className={`gl gl-lamp${scene.lamp === 'dipped' ? ' on' : ''}`} src={ART.lampDip} alt="" draggable={false} />
        <img className={`gl gl-listening${scene.pane === 'listening' ? ' on' : ''}`} src={ART.listening} alt="" draggable={false} />
        <img className={`gl gl-contact${scene.pane === 'contact' ? ' on' : ''}`} src={ART.contact} alt="" draggable={false} />
        {scene.mist > 0 && (
          // Keyed on the value so each breath restarts the fade-in, then the mist lingers faintly.
          <img key={scene.mist} className="gl gl-mist" src={ART.mist} alt="" draggable={false}
            style={{ '--mist': scene.mist } as CSSProperties} />
        )}
        <div className="gl gl-grade" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}
