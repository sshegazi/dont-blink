import * as THREE from 'three';

/**
 * Procedural textures for the corridor, drawn on canvases at start-up (no image files, nothing
 * downloaded). Institutional tiles with grime, stained concrete, ceiling panels. Seeded, so the
 * corridor looks the same every run.
 */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

function grime(ctx: CanvasRenderingContext2D, w: number, h: number, r: () => number, amount: number, fromTop = false) {
  for (let i = 0; i < amount; i++) {
    const x = r() * w, y = fromTop ? r() * h * 0.35 : r() * h, rad = 6 + r() * 60;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(20,16,10,${0.08 + r() * 0.22})`);
    g.addColorStop(1, 'rgba(20,16,10,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // drips running down
  for (let i = 0; i < amount / 6; i++) {
    const x = r() * w, len = 20 + r() * h * 0.5, y = fromTop ? 0 : r() * h * 0.5;
    ctx.fillStyle = `rgba(25,20,12,${0.1 + r() * 0.2})`;
    ctx.fillRect(x, y, 1 + r() * 2, len);
  }
}

function finish(c: HTMLCanvasElement, repeatX: number, repeatY: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Wall: pale tiles on the lower half, painted plaster above, a dark stripe between. */
export function wallTexture(): THREE.CanvasTexture {
  const W = 512, H = 512;
  const [c, ctx] = canvas(W, H);
  const r = rng(7);
  ctx.fillStyle = '#b9b6a6';
  ctx.fillRect(0, 0, W, H);
  // tiles (lower 55%)
  const tileTop = H * 0.45, tw = 64, th = 32;
  for (let y = tileTop; y < H; y += th) {
    for (let x = 0; x < W; x += tw) {
      const v = 190 + Math.floor(r() * 25);
      ctx.fillStyle = `rgb(${v},${v + 2},${v - 8})`;
      ctx.fillRect(x + 2, y + 2, tw - 4, th - 4);
      if (r() < 0.05) { ctx.fillStyle = 'rgba(30,25,15,0.5)'; ctx.fillRect(x + r() * tw, y, 2, th); } // cracked
    }
  }
  ctx.fillStyle = '#6f6c60';
  for (let y = tileTop; y < H; y += th) ctx.fillRect(0, y, W, 2);
  for (let x = 0; x < W; x += tw) ctx.fillRect(x, tileTop, 2, H - tileTop);
  // dado stripe
  ctx.fillStyle = '#3d4a3a';
  ctx.fillRect(0, tileTop - 14, W, 14);
  grime(ctx, W, H, r, 140);
  // something wrote on the wall, long ago
  ctx.strokeStyle = 'rgba(40,20,15,0.35)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    const x = 60 + r() * 380, y = 80 + r() * 100;
    ctx.moveTo(x, y);
    for (let k = 0; k < 6; k++) ctx.lineTo(x + k * 9 + r() * 6, y + (r() - 0.5) * 30);
    ctx.stroke();
  }
  return finish(c, 8, 1);
}

export function floorTexture(): THREE.CanvasTexture {
  const W = 512, H = 512;
  const [c, ctx] = canvas(W, H);
  const r = rng(11);
  ctx.fillStyle = '#5b5a52';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 6000; i++) {
    const v = 60 + Math.floor(r() * 60);
    ctx.fillStyle = `rgba(${v},${v},${v - 6},0.25)`;
    ctx.fillRect(r() * W, r() * H, 2, 2);
  }
  // linoleum seams
  ctx.fillStyle = 'rgba(20,20,15,0.6)';
  for (let y = 0; y < H; y += 128) ctx.fillRect(0, y, W, 2);
  grime(ctx, W, H, r, 120);
  // a long drag mark down the middle
  ctx.fillStyle = 'rgba(30,18,12,0.28)';
  for (let y = 0; y < H; y += 2) ctx.fillRect(W * 0.46 + Math.sin(y * 0.05) * 6, y, 18 + r() * 6, 2);
  return finish(c, 2, 12);
}

export function ceilingTexture(): THREE.CanvasTexture {
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H);
  const r = rng(23);
  ctx.fillStyle = '#9d9b8f';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#55554c';
  for (let x = 0; x < W; x += 64) ctx.fillRect(x, 0, 3, H);
  for (let y = 0; y < H; y += 64) ctx.fillRect(0, y, W, 3);
  for (let i = 0; i < 6; i++) { // water stains
    const x = r() * W, y = r() * H, rad = 10 + r() * 30;
    const g = ctx.createRadialGradient(x, y, rad * 0.6, x, y, rad);
    g.addColorStop(0, 'rgba(90,70,40,0.15)'); g.addColorStop(0.9, 'rgba(60,45,25,0.35)'); g.addColorStop(1, 'rgba(60,45,25,0)');
    ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  ctx.fillStyle = '#0a0a08'; ctx.fillRect(64 + 3, 128 + 3, 61, 61); // one panel missing
  return finish(c, 1, 8);
}
