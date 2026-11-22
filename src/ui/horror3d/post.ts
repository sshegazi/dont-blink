/**
 * The camera look: a low-resolution frame pushed through a night-vision / VHS pass.
 *  - green phosphor night vision (camera 1) or grey security monochrome (camera 2), in the game's
 *    acid-green identity
 *  - gain: how far the camera amplifies the dark (the LOW LIGHT reveal ramps this up)
 *  - grain that grows with the gain, scanlines, slight barrel distortion, vignette
 *  - tape tearing (glitch) that shifts rows sideways but never brightens the picture
 * Safety: nothing here makes sudden brightness jumps. Brightness follows the 3D lights, which only
 * flash on Horror Agent flash cues (rate limited to 3 per second).
 */
export const POST_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export const POST_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D tDiffuse;
uniform float uTime, uGain, uNoise, uGlitch, uBlack, uMono, uScare, uScareT;
uniform vec2 uRes;
varying vec2 vUv;

float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec2 c = vUv - 0.5;
  float r2 = dot(c, c);
  vec2 uv = 0.5 + c * (1.0 + 0.10 * r2);                      // barrel
  if (uScare > 0.0) {
    // the held jumpscare frame: a slow push-in and a 12 fps stutter (position only, never brightness)
    uv = 0.5 + (uv - 0.5) * (1.0 - 0.10 * min(uScareT / 2.0, 1.0));
    float st = floor(uTime * 12.0);
    uv += (vec2(rand(vec2(st, 1.0)), rand(vec2(st, 2.0))) - 0.5) * 0.025 * uScare;
  }
  float tick = floor(uTime * 24.0);
  float row = floor(uv.y * 48.0);
  float tearOn = step(0.55, rand(vec2(row * 1.7, tick)));
  uv.x += uGlitch * tearOn * (rand(vec2(row, tick)) - 0.5) * 0.12; // tape tearing
  uv.x += sin(uv.y * 180.0 + uTime * 3.0) * 0.0006;           // a little wobble
  float ca = 0.0012 + uGlitch * 0.008;
  vec3 col = vec3(
    texture2D(tDiffuse, uv + vec2(ca, 0.0)).r,
    texture2D(tDiffuse, uv).g,
    texture2D(tDiffuse, uv - vec2(ca, 0.0)).b);
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  if (uScare > 0.0) {
    // smeared sideways, like the reference footage: average along the row
    vec3 acc = vec3(0.0);
    for (int i = -4; i <= 4; i++) acc += texture2D(tDiffuse, uv + vec2(float(i) * 0.011 * uScare, 0.0)).rgb;
    lum = mix(lum, dot(acc / 9.0, vec3(0.299, 0.587, 0.114)), 0.65);
  }
  lum = pow(max(lum * uGain, 0.0), 0.75);                      // gain, gentle curve
  lum = min(lum, 1.05);
  vec3 nv = vec3(0.50, 1.0, 0.42) * lum + vec3(0.0, 0.015, 0.0);
  vec3 mono = vec3(lum * 0.92);
  vec3 outc = mix(nv, mono, uMono);
  if (uScare > 0.0) {
    // the colour breaks: posterized into blood red and sickly yellow, nothing like the calm green
    float q = floor(min(lum * 1.45, 1.0) * 5.0) / 4.0;   // lifted first, so faces keep their features
    vec3 pal = mix(vec3(0.03, 0.0, 0.0), vec3(0.72, 0.02, 0.03), smoothstep(0.0, 0.45, q));
    pal = mix(pal, vec3(1.0, 0.86, 0.5), smoothstep(0.55, 1.0, q));
    outc = mix(outc, pal, uScare);
  }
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
