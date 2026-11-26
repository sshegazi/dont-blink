/**
 * The camera look: a low-resolution frame pushed through a night-vision / VHS pass.
 *  - green phosphor night vision (camera 1) or grey security monochrome (camera 2), in the game's
 *    acid-green identity
 *  - gain: how far the camera amplifies the dark (the LOW LIGHT reveal ramps this up)
 *  - grain that grows with the gain, scanlines, slight barrel distortion, vignette
 *  - tape tearing (glitch) that shifts rows sideways but never brightens the picture
 * Safety: nothing here makes sudden brightness jumps of its own. Brightness follows the 3D lights, and the one red
 * frame of a hit (uRed) is shown only while a flash the limiter let through is lit; the 3D lights only
 * flash on Horror Agent flash cues (rate limited to 3 per second).
 */
export const POST_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export const POST_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D tDiffuse;
uniform float uTime, uGain, uNoise, uGlitch, uBlack, uMono, uScare, uScareT, uRed;
uniform vec2 uRes;
varying vec2 vUv;

float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec2 c = vUv - 0.5;
  float r2 = dot(c, c);
  vec2 uv = 0.5 + c * (1.0 + 0.10 * r2);                      // barrel
  if (uScare > 0.0) {
    // the hit: the tape judders (position only, never brightness)
    float st = floor(uTime * 15.0);
    uv += (vec2(rand(vec2(st, 1.0)), rand(vec2(st, 2.0))) - 0.5) * 0.012 * uScare;
  }
  float tick = floor(uTime * 24.0);
  float row = floor(uv.y * 48.0);
  float tearOn = step(0.55, rand(vec2(row * 1.7, tick)));
  uv.x += uGlitch * tearOn * (rand(vec2(row, tick)) - 0.5) * 0.12; // tape tearing
  uv.x += sin(uv.y * 180.0 + uTime * 3.0) * 0.0006;           // a little wobble
  float ca = 0.0012 + uGlitch * 0.008 + uScare * 0.004;
  vec3 col = vec3(
    texture2D(tDiffuse, uv + vec2(ca, 0.0)).r,
    texture2D(tDiffuse, uv).g,
    texture2D(tDiffuse, uv - vec2(ca, 0.0)).b);
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  lum = pow(max(lum * uGain, 0.0), 0.75);                      // gain, gentle curve
  // the hit: the camera is overwhelmed: blacks crushed (eyes and mouth go to pure black), pale skin blown out
  lum = mix(lum, smoothstep(0.06, 0.8, lum), uScare);
  lum = min(lum, 1.05);
  vec3 nv = vec3(0.50, 1.0, 0.42) * lum + vec3(0.0, 0.015, 0.0);
  vec3 mono = vec3(lum * 0.92);
  vec3 outc = mix(nv, mono, uMono);
  outc = mix(outc, vec3(lum * 0.95), 0.3 * uScare);            // the hit bleaches the green toward white
  outc = mix(outc, vec3(1.0, 0.07, 0.04) * (0.3 + lum), uRed);  // one red frame on the hit (a limited flash)
  float g = rand(floor(uv * uRes) + fract(uTime * 7.3) * 91.0);
  outc += (g - 0.5) * uNoise;                                  // grain
  outc *= 0.86 + 0.14 * sin(uv.y * uRes.y * 3.14159);          // scanlines
  outc *= smoothstep(0.9, 0.28, length(c * vec2(1.0, 1.15)));  // vignette
  float band = smoothstep(0.0, 0.03, abs(fract(uv.y * 0.6 - uTime * 0.05) - 0.5));
  outc *= 0.94 + 0.06 * band;                                  // a slow tracking band rolls through
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) outc = vec3(0.0);
  outc *= 1.0 - uBlack;
  gl_FragColor = vec4(clamp(outc, 0.0, 1.0), 1.0);
}
`;
