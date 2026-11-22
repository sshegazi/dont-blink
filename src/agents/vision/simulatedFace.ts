import type { SimFrame } from './simulatedParticipant';

/**
 * Draws a schematic face for the monitor while a simulated participant is playing. It is a plain line
 * drawing, not a picture of anyone, and it is labelled so nobody mistakes it for the live camera.
 * Eyes narrow as the closure score rises and turn red once they are past the blink threshold.
 */
export function drawSimulatedFace(ctx: CanvasRenderingContext2D, w: number, h: number, f: SimFrame, threshold: number): void {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#05080a';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(182,255,60,0.04)';
  for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);

  ctx.font = `${Math.round(h * 0.035)}px monospace`;
  ctx.fillStyle = 'rgba(182,255,60,0.8)';
  ctx.fillText('SIMULATED PARTICIPANT', w * 0.04, h * 0.07);

  if (!f.faceFound) {
    ctx.fillStyle = 'rgba(217,228,208,0.7)';
    ctx.textAlign = 'center';
    ctx.fillText('no face in frame', w / 2, h / 2);
    ctx.textAlign = 'start';
    return;
  }

  const turned = f.offAxis;
  const cx = w / 2 + (turned ? w * 0.16 : 0);
  const cy = h / 2;
  const squash = turned ? 0.7 : 1;
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(182,255,60,0.45)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, w * 0.19 * squash, h * 0.36, 0, 0, Math.PI * 2);
  ctx.stroke();

  const eyeDx = w * 0.08 * squash;
  const eyeY = cy - h * 0.06;
  const drawEye = (x: number, score: number) => {
    const closed = score >= threshold;
    const open = 1 - Math.min(1, Math.max(0, score));
    ctx.strokeStyle = closed ? '#ff3b30' : '#b6ff3c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(x, eyeY, w * 0.045 * squash, Math.max(1.5, h * 0.03 * open), 0, 0, Math.PI * 2);
    ctx.stroke();
    if (!closed) {
      ctx.fillStyle = '#d9e4d0';
      ctx.beginPath();
      ctx.arc(x, eyeY, Math.max(1.5, h * 0.012 * open), 0, Math.PI * 2);
      ctx.fill();
    }
  };
  drawEye(cx - eyeDx, f.left);
  drawEye(cx + eyeDx, f.right);

  ctx.strokeStyle = 'rgba(182,255,60,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy - h * 0.02);
  ctx.lineTo(cx - w * 0.012 * squash, cy + h * 0.08);
  ctx.lineTo(cx + w * 0.012 * squash, cy + h * 0.08);
  ctx.moveTo(cx - w * 0.06 * squash, cy + h * 0.17);
  ctx.lineTo(cx + w * 0.06 * squash, cy + h * 0.17);
  ctx.stroke();
}
