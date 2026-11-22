import { useEffect, useRef } from 'react';
import { vision } from '../../runtime';
import { useVision } from '../hooks/useVision';

/** Surveillance monitor: the live camera with the tracking overlay, or a clear camera-off state. */
export function CameraPanel({ large = false }: { large?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const v = useVision();
  const on = v.camera === 'on';

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    el.append(vision.video, vision.canvas);
    void vision.video.play().catch(() => {}); // moving a video between pages can pause it
    // Only take the camera elements away if this host still holds them (the Control Center may have taken over).
    return () => {
      if (vision.video.parentElement === el) vision.video.remove();
      if (vision.canvas.parentElement === el) vision.canvas.remove();
    };
  }, []);

  return (
    <figure className={`monitor${large ? ' monitor-large' : ''}`}>
      <div className="monitor-screen">
        {!on && (
          <>
            <svg className="reticle" viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="28" fill="none" stroke="currentColor" strokeWidth="0.8" />
              <ellipse cx="50" cy="50" rx="14" ry="7" fill="none" stroke="currentColor" strokeWidth="0.8" />
              <circle cx="50" cy="50" r="2.5" fill="currentColor" />
              <path d="M50 12v10M50 78v10M12 50h10M78 50h10" stroke="currentColor" strokeWidth="0.8" />
            </svg>
            <p className="monitor-msg">{v.camera === 'starting' ? 'starting camera...' : 'camera off'}</p>
          </>
        )}
        <div className="monitor-feed" ref={host} />
      </div>
      <figcaption className="monitor-bar">
        <span><i className={`dot${on ? ' dot-live' : ''}`} /> cam 01: {on ? (v.simulated ? 'simulated' : 'live') : 'off'}</span>
        <span>{on ? `${v.fps} fps` : 'no signal'}</span>
      </figcaption>
    </figure>
  );
}
