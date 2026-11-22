import { useEffect, useRef } from 'react';
import { vision } from '../../runtime';

/**
 * Keeps the camera video IN the page while the player only sees the room. Browsers pause a video
 * element that is removed from the document, which would freeze blink detection, so during the
 * game the video sits here: in the DOM, playing, but invisible and out of the way.
 */
export function HiddenCamera() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    el.append(vision.video, vision.canvas);
    void vision.video.play().catch(() => {});
    // Only take the camera elements away if this host still holds them (a second host may have taken over).
    return () => {
      if (vision.video.parentElement === el) vision.video.remove();
      if (vision.canvas.parentElement === el) vision.canvas.remove();
    };
  }, []);
  return <div ref={host} className="hidden-camera" aria-hidden="true" />;
}
