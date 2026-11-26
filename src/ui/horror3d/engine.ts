import * as THREE from 'three';
import type { SceneState, ActiveVisual } from '../../agents/horror/horrorAgent';
import { RUSH_MS, CRAWL_HIT, FACE_HIT, type VisualEffect } from '../../agents/horror/horrorLibrary';
import { wallTexture, floorTexture, ceilingTexture } from './textures';
import { buildWatcher, buildCrawler, poseCrawler, buildFace, type Watcher, type Crawler, type Face } from './creatures';
import { POST_VERTEX, POST_FRAGMENT } from './post';
import { buildLocations, type Location } from './locations';

/**
 * The horror window: a live 3D security-camera feed of a corridor somewhere in the facility,
 * rendered small and pushed through a night-vision / VHS shader (src/ui/horror3d/post.ts).
 *
 * It DRAWS the Horror Agent's state and decides nothing: the persistent scene (where the Watcher
 * stands, how dark it is) and the active visual cues, each animated by how long ago it started.
 * Brightness only ever jumps on a `flash` cue that the Horror Agent let through its flash limiter.
 */
export interface FeedState { scene: SceneState; visuals: readonly ActiveVisual[]; paused: boolean }

const CLING_UP = new THREE.Vector3(0, -0.78, 0.62).normalize();
const CORRIDOR = { width: 2.6, height: 2.8, length: 30 };
/** Where the Watcher stands for each distance (0 = not there). */
const WATCHER_AT: readonly { z: number; x: number; tilt: number }[] = [
  { z: 0, x: 0, tilt: 0 },
  { z: -14.8, x: 0.05, tilt: 0.12 },
  { z: -9.5, x: -0.35, tilt: -0.3 },
  { z: -5.2, x: 0.3, tilt: 0.42 },
  { z: -2.4, x: 0.05, tilt: -0.55 },
];
const LIGHT_Z = [-2.5, -7.5, -12.5, -17.5, -23];
const LIGHT_BASE = [1.2, 0.9, 1.0, 0.8, 0]; // the last tube is dead: the far end is dark

export class HorrorEngine {
  private renderer: THREE.WebGLRenderer;
  private target: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private cam1 = new THREE.PerspectiveCamera(64, 16 / 9, 0.05, 60);
  private cam2 = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 60);
  private postScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private post: THREE.ShaderMaterial;
  private fixtures: { light: THREE.PointLight; tube: THREE.MeshBasicMaterial; base: number }[] = [];
  private ambient = new THREE.AmbientLight(0x9fb59a, 0.05);
  private ir = new THREE.PointLight(0xffffff, 0, 22, 1.0);
  private watcher: Watcher;
  private tall: Watcher;
  private shadow: Watcher;
  private cling: Watcher;
  private crawler: Crawler;
  private face: Face | null = null;
  private fallbackFace: THREE.Group;
  private state: FeedState = { scene: { watcher: 0, dark: 0 }, visuals: [], paused: false };
  private starts = new Map<number, number>();
  private raf = 0;
  private resizeObs: ResizeObserver;
  private t0 = performance.now();
  private disposed = false;
  /** Development only: a frozen clock and a locked state, so exact moments can be rendered and checked. */
  private frozen: number | null = null;
  private locked = false;
  /** Where the creature's head was when the hit began, and where it is each frame before (the rush starts there). */
  private hitFrom: THREE.Vector3 | null = null;
  private lastHead = new THREE.Vector3();
  private watcherFace: Face | null = null;
  private crawlerFace: Face | null = null;
  private now = () => this.frozen ?? performance.now();

  /** The other cameras' rooms (CAM 03-05) and the one dim light the feed moves into whichever room is on screen. */
  private locations: Location[] = [];
  private roomLight = new THREE.PointLight(0xdfe8d6, 0, 22, 1.0);
  /** A full-viewport glow over the whole screen (the radiant pulse). */
  private radiance: HTMLDivElement;

  constructor(private canvas: HTMLCanvasElement, private screen: HTMLElement, private hud: HTMLElement) {
    this.radiance = document.createElement('div');
    this.radiance.className = 'radiance';
    this.radiance.setAttribute('aria-hidden', 'true');
    document.body.appendChild(this.radiance);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.target = new THREE.WebGLRenderTarget(480, 270, { depthBuffer: true });
    this.target.texture.minFilter = THREE.LinearFilter;
    this.post = new THREE.ShaderMaterial({
      vertexShader: POST_VERTEX, fragmentShader: POST_FRAGMENT, depthTest: false, depthWrite: false,
      uniforms: {
        tDiffuse: { value: this.target.texture }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(480, 270) },
        uGain: { value: 1.4 }, uNoise: { value: 0.08 }, uGlitch: { value: 0 }, uBlack: { value: 0 }, uMono: { value: 0 }, uScare: { value: 0 }, uScareT: { value: 0 }, uRed: { value: 0 },
      },
    });
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post));

    this.buildCorridor();
    const pale = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.9 });
    const black = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const grey = new THREE.MeshStandardMaterial({ color: 0xaaa597, roughness: 0.8 });
    const gown = new THREE.MeshStandardMaterial({ color: 0xb8b4a6, roughness: 1, side: THREE.DoubleSide });
    this.watcher = buildWatcher(pale, black, 2.4, gown);
    this.tall = buildWatcher(grey, black, 3.0);
    this.shadow = buildWatcher(black, black, 2.5, black);
    this.cling = buildWatcher(new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.9, emissive: 0x4a463e }), black, 2.0);
    const hide = new THREE.MeshStandardMaterial({ color: 0x9a8f7c, roughness: 0.5, metalness: 0.05 }); // sickly, wet
    const bone = new THREE.MeshStandardMaterial({ color: 0xe8e0c8, roughness: 0.4 });
    this.crawler = buildCrawler(hide, black, bone);
    this.crawler.root.scale.setScalar(1.5);
    this.fallbackFace = buildWatcher(pale, black, 2.4).head;
    this.fallbackFace.scale.setScalar(1.6);
    for (const o of [this.watcher.root, this.tall.root, this.shadow.root, this.cling.root, this.crawler.root, this.fallbackFace]) { o.visible = false; this.scene.add(o); }

    this.cam1.position.set(0.85, 2.3, 1.2);
    this.cam1.lookAt(-0.15, 1.3, -20);
    this.cam2.position.set(-1.05, 2.62, -11);
    this.cam2.lookAt(0.5, 1.9, 1);
    this.scene.add(this.ambient, this.ir, this.roomLight);
    this.locations = buildLocations(this.scene, pale, black);
    this.scene.fog = new THREE.FogExp2(0x010201, 0.034);
    this.scene.background = new THREE.Color(0x000000);

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas);
    this.resize();
  }

  /** Attaches the head scan once it has loaded (see sceneAssets). */
  setHead(geometry: THREE.BufferGeometry, map: THREE.Texture | null) {
    if (this.disposed || this.face) return;
    this.face = buildFace(geometry, map);
    this.face.root.visible = false;
    this.scene.add(this.face.root);
    // The Watcher gets the same human face, but chalk white like a mannequin: a person, smoothed over.
    this.watcherFace = buildFace(geometry, null, 0xe4e0d6, 'watcher');
    this.watcherFace.root.scale.setScalar(1.35);
    this.watcherFace.root.position.set(0, 0.05, -0.02);
    this.watcher.head.children.forEach((c) => { c.visible = false; });
    this.watcher.head.add(this.watcherFace.root);
    // The crawler wears a face too, grey and upside down, its jaw hanging open.
    this.crawlerFace = buildFace(geometry, null, 0x8a8478, 'crawler');
    this.crawlerFace.root.rotation.set(0, Math.PI, Math.PI);
    this.crawlerFace.root.scale.setScalar(1.25);
    this.crawler.head.children.forEach((c) => { c.visible = false; });
    this.crawler.head.add(this.crawlerFace.root);
  }

  /** Development only: shows `state` as it looks `ageMs` after its visuals started, frozen. */
  debugShow(state: FeedState, ageMs: number) {
    this.locked = true;
    this.frozen = performance.now();
    this.starts.clear();
    // a visual may carry its own age (ageMs), for scripted previews of a whole event
    for (const v of state.visuals) this.starts.set(v.key, this.frozen - ((v as { ageMs?: number }).ageMs ?? ageMs));
    this.state = state;
    this.frame();
  }

  update(state: FeedState) {
    if (this.locked) return;
    const now = this.now();
    const keys = new Set(state.visuals.map((v) => v.key));
    for (const v of state.visuals) if (!this.starts.has(v.key)) this.starts.set(v.key, now);
    for (const k of [...this.starts.keys()]) if (!keys.has(k)) this.starts.delete(k);
    this.state = state;
  }

  start() {
    // At most ~30 fps: the feed is a security camera (it looks right at 30), and every frame not drawn here is time the
    // face tracker gets on the same thread. A playtest showed tracking down to 11 fps, slow enough to miss blinks.
    let last = 0;
    const loop = (now: number) => {
      if (this.disposed) return;
      this.raf = requestAnimationFrame(loop);
      if (now - last < 1000 / 31) return;
      last = now;
      this.frame();
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** Renders one frame now (used by tests and screenshots). */
  renderOnce() { this.frame(); }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) { for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose(); mat.dispose(); }
    });
    this.target.dispose();
    this.post.dispose();
    this.renderer.dispose();
    this.radiance.remove();
  }

  // ---------------------------------------------------------------------------
  private resize() {
    // the drawing buffer is capped at 1280 px wide (the feed is low resolution anyway; CSS scales it up full screen)
    const cw = Math.max(2, this.canvas.clientWidth), ch = Math.max(2, this.canvas.clientHeight);
    const k = Math.min(1, 1280 / cw);
    const w = Math.max(2, Math.round(cw * k)), h = Math.max(2, Math.round(ch * k));
    this.renderer.setSize(w, h, false);
    const tw = Math.min(560, w), th = Math.max(2, Math.round((tw * h) / w));
    this.target.setSize(tw, th);
    (this.post.uniforms.uRes!.value as THREE.Vector2).set(tw, th);
    for (const c of [this.cam1, this.cam2, ...this.locations.map((l) => l.camera)]) { c.aspect = w / h; c.updateProjectionMatrix(); }
  }

  private buildCorridor() {
    const { width: W, height: H, length: L } = CORRIDOR;
    const mat = (map: THREE.Texture, rough = 0.9) => new THREE.MeshStandardMaterial({ map, roughness: rough });
    const plane = (w: number, h: number, m: THREE.Material) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    const floor = plane(W, L, mat(floorTexture(), 0.7)); floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, -L / 2 + 2);
    const ceil = plane(W, L, mat(ceilingTexture())); ceil.rotation.x = Math.PI / 2; ceil.position.set(0, H, -L / 2 + 2);
    const wt = wallTexture();
    const left = plane(L, H, mat(wt)); left.rotation.y = Math.PI / 2; left.position.set(-W / 2, H / 2, -L / 2 + 2);
    const right = plane(L, H, mat(wt.clone())); right.rotation.y = -Math.PI / 2; right.position.set(W / 2, H / 2, -L / 2 + 2);
    const back = plane(W, H, mat(wt.clone())); back.position.set(0, H / 2, 2.2); back.rotation.y = Math.PI;
    this.scene.add(floor, ceil, left, right, back);
    // the far end: a wall with an open doorway into darkness
    const endZ = -L + 2;
    const endMat = mat(wallTexture());
    const sideW = (W - 1.0) / 2;
    for (const s of [-1, 1]) {
      const p = plane(sideW, H, endMat); p.position.set(s * (0.5 + sideW / 2), H / 2, endZ); this.scene.add(p);
    }
    const lintel = plane(1.0, H - 2.1, endMat); lintel.position.set(0, 2.1 + (H - 2.1) / 2, endZ); this.scene.add(lintel);
    const voidM = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const doorway = plane(1.0, 2.1, voidM); doorway.position.set(0, 1.05, endZ - 0.4); this.scene.add(doorway);
    // side doors along the corridor, some ajar (darkness behind)
    [[-1, -5.5], [1, -10], [-1, -15.5], [1, -19]].forEach(([s, z], i) => {
      const frame = plane(1.0, 2.15, new THREE.MeshStandardMaterial({ color: 0x3a3c33, roughness: 0.7 }));
      frame.rotation.y = s! < 0 ? Math.PI / 2 : -Math.PI / 2;
      frame.position.set(s! * (W / 2 - 0.01), 1.07, z!);
      this.scene.add(frame);
      if (i % 2 === 1) {
        const gap = plane(0.28, 2.05, voidM);
        gap.rotation.y = frame.rotation.y;
        gap.position.set(s! * (W / 2 - 0.02), 1.03, z! + 0.33);
        this.scene.add(gap);
      }
    });
    // pipes along the ceiling corner
    const pipeM = new THREE.MeshStandardMaterial({ color: 0x4b4d44, roughness: 0.5, metalness: 0.4 });
    for (const [x, y, r] of [[W / 2 - 0.12, H - 0.12, 0.05], [W / 2 - 0.26, H - 0.09, 0.03]] as const) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 8), pipeM);
      pipe.rotation.x = Math.PI / 2; pipe.position.set(x, y, -L / 2 + 2); this.scene.add(pipe);
    }
    // fluorescent tubes
    LIGHT_Z.forEach((z, i) => {
      const tube = new THREE.MeshBasicMaterial({ color: 0xf2ffe8 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 1.2), tube);
      m.position.set(0, H - 0.03, z);
      this.scene.add(m);
      const light = new THREE.PointLight(0xe6f2dc, 0, 9, 1.4);
      light.position.set(0, H - 0.25, z);
      this.scene.add(light);
      this.fixtures.push({ light, tube, base: LIGHT_BASE[i]! });
    });
  }

  /** The newest active visual of a kind, and how long ago it started (ms). */
  private active(effect: VisualEffect): { v: ActiveVisual; t: number } | null {
    const now = this.now();
    let best: { v: ActiveVisual; t: number } | null = null;
    for (const v of this.state.visuals) {
      if (v.effect !== effect) continue;
      const t = now - (this.starts.get(v.key) ?? now);
      if (!best || t < best.t) best = { v, t };
    }
    return best;
  }

  private frame() {
    const time = (this.now() - this.t0) / 1000;
    const { scene, paused } = this.state;
    const flash = this.state.visuals.find((v) => v.effect === 'flash' && v.flash);
    const flashT = flash ? this.now() - (this.starts.get(flash.key) ?? 0) : Infinity;
    const lowlight = this.active('lowlight');
    const cam2 = this.active('cam2');
    const crawl = this.active('crawler');
    const approach = this.active('approach');
    const unfold = this.active('unfold');
    const silhouette = this.active('silhouette');
    const cling = this.active('cling');
    const blackout = this.active('blackout');
    const glitch = this.active('glitch');
    const jolt = this.active('jolt');
    const scare = this.active('scare');
    const surge = this.active('surge');

    // ---- the hit (every jumpscare): RUSH_MS of the creature coming at the lens, then it holds there -------------
    // The camera drops frames as it comes (20 fps steps), the approach accelerates, and the take decides where from.
    const hitting = !paused && scare && scare.v.variant === 'full' ? scare : null;
    const hitT = hitting ? hitting.t : -1;
    const rushE = !hitting ? 0 : hitT >= RUSH_MS ? 1 : Math.pow((Math.floor(hitT / 50) * 50) / RUSH_MS, 2.2); // at the lens exactly on the hit
    const atLens = !!hitting && hitT >= RUSH_MS;
    // while it fills the screen the smile keeps stretching wider (past where a face ends) and the jaw keeps dropping
    const widen = (ms: number) => 1 + 0.65 * Math.min(1, Math.max(0, ms) / 800);
    const gape = (ms: number) => 0.55 + 0.45 * Math.min(1, Math.max(0, ms) / 600);
    const holdT = atLens ? hitT - RUSH_MS : 0;
    // the mouth comes as a slit and tears open in the first ~220 ms at the lens
    const cut = (ms: number) => Math.min(1, Math.max(0, ms) / 220);
    const openNow = atLens ? 0.1 + 0.9 * cut(holdT) : 0.1;
    if (!hitting) this.hitFrom = null;
    // an ambush: no rush, the creature is simply at the lens of whichever camera is on screen
    const ambF = this.active('ambush_face'), ambC = this.active('ambush_crawler');
    const ambush = !paused ? [ambF, ambC].find((a) => a && a.v.variant === 'full') ?? null : null;

    // ---- light ---------------------------------------------------------------
    let light = paused ? 0.9 : 1 - scene.dark * 0.85;
    if (lowlight) light = 0;
    if (flashT < 220) light = Math.max(light, 2.6 * (1 - flashT / 220));
    // a surge: the tubes blaze harsh and white for a moment (it rides on a limited flash, never without one)
    if (surge && surge.v.variant === 'full' && flashT < 450) light = Math.max(light, 3.6 * (1 - Math.max(0, flashT - 150) / 300));
    this.fixtures.forEach((f, i) => {
      // the far tube is dying: a slow, smooth sag (never a sudden jump)
      const dying = i === 3 ? 0.7 + 0.3 * Math.sin(time * 1.7) : 1;
      const v = f.base * light * dying;
      f.light.intensity = v * 3;
      f.tube.color.setScalar(Math.min(1, 0.06 + v * 0.8));
    });
    this.ambient.intensity = 0.04 + 0.05 * light;

    // ---- camera ----------------------------------------------------------------
    // another camera on screen? (CAM 03-05: the tour of the facility, or an ambush there)
    const room = paused ? null : this.locations.map((l) => ({ l, a: this.active(l.id) })).find((x) => x.a) ?? null;
    const cam = room ? room.l.camera : cam2 && !paused ? this.cam2 : this.cam1;
    this.cam1.position.set(0.85, 2.3, 1.2);
    this.cam1.lookAt(-0.15, 1.3, -20);
    this.cam1.rotation.z += Math.sin(time * 0.7) * 0.002; // the mount hums
    if ((jolt && jolt.v.variant === 'full') || atLens || ambush) {
      // knocked on the hit, and it keeps shaking while the thing is at the lens
      const k = (jolt && jolt.v.variant === 'full' ? Math.max(0, 1 - jolt.t / jolt.v.durationMs) * 0.09 : 0) + (atLens || ambush ? 0.012 : 0);
      this.cam1.position.x += (Math.random() - 0.5) * k; this.cam1.position.y += (Math.random() - 0.5) * k;
      this.cam1.rotation.z += (Math.random() - 0.5) * k;
    }
    const forward = new THREE.Vector3(); this.cam1.getWorldDirection(forward);
    this.ir.position.copy(this.cam1.position);
    this.ir.intensity = lowlight ? 0 : 1.1; // the camera's own infrared lamp: pale things glow
    // the rooms: lit by their camera's infrared lamp and one dim, slightly unsteady room light
    this.roomLight.intensity = 0;
    for (const l of this.locations) l.figure.root.visible = false;
    if (room) {
      this.ir.position.copy(room.l.camera.position);
      this.roomLight.position.copy(room.l.lamp);
      this.roomLight.intensity = 4.2 * (0.85 + 0.15 * Math.sin(time * 9.0) * Math.sin(time * 2.3));
      this.ambient.intensity = 0.16;
      this.ir.intensity = 2.2;
      const pose = room.a!.v.pose ?? 0, f = room.l.figure;
      if (pose > 0) {
        const spot = room.l.spots[pose === 3 ? 1 : 0] ?? room.l.spots[0]!;
        f.root.visible = true;
        f.root.position.copy(spot);
        f.root.rotation.set(0, 0, 0);
        const c = room.l.camera.position;
        f.root.lookAt(c.x, spot.y, c.z);
        if (pose === 2) f.root.rotateY(Math.PI);                       // its back to you, facing the wall
        f.head.rotation.set(pose === 1 && room.l.id === 'cam3' ? -0.45 : 0.05, 0, pose === 3 ? 0.35 : 0.12); // looking up the stairs / tilted
        f.body.scale.y = 1 + Math.sin(time * 1.3) * 0.004;
      }
    }

    // ---- the Watcher -----------------------------------------------------------
    const w = this.watcher;
    w.root.visible = scene.watcher > 0;
    if (w.root.visible) {
      const at = WATCHER_AT[scene.watcher]!;
      w.root.position.set(at.x, 0, at.z);
      w.root.scale.setScalar(1);
      w.head.rotation.set(0.1, 0, at.tilt);
      w.root.lookAt(this.cam1.position.x, 0, this.cam1.position.z);
      // the closer it is, the more it seems to breathe
      w.body.scale.y = 1 + Math.sin(time * 1.3) * 0.004 * scene.watcher;
      if (this.watcherFace) {
        // it smiles a little more each time it is closer
        const u = this.watcherFace.uniforms;
        u.uJaw.value = 0.04 * scene.watcher; u.uGrin.value = 0.2 * scene.watcher; u.uSpread.value = 0.15 * scene.watcher; u.uEyes.value = 1; u.uOpen.value = 1;
        this.watcherFace.root.rotation.set(0, 0, 0);
      }
      if (approach && approach.v.variant === 'full') {
        // it is in the lens
        const p = hitting ? rushE : 1;
        const target = this.cam1.position.clone().add(forward.clone().multiplyScalar(0.5));
        const from = new THREE.Vector3(at.x, 0, at.z);
        w.root.position.lerpVectors(from, new THREE.Vector3(target.x, this.cam1.position.y - 2.2 * 1.02, target.z), p * p);
        // face the lens from where it is now (aimed from far down the corridor it would turn side-on up close)
        w.root.lookAt(this.cam1.position.x, w.root.position.y, this.cam1.position.z);
        w.head.rotation.set(0.05, 0, -0.25 + (atLens ? Math.sin(time * 40) * 0.06 : 0));
        if (this.watcherFace) {
          // in the lens: the grin splits open, the eyes too wide
          const u = this.watcherFace.uniforms, k = atLens ? Math.min(1, (hitT - RUSH_MS) / 160) : 0.2;
          u.uGrin.value = atLens ? widen(holdT) : 0.62 + 0.38 * rushE; u.uJaw.value = 0.55 * k + (atLens ? 0.3 * Math.min(1, holdT / 600) : 0);
          u.uSpread.value = 1; u.uEyes.value = 1; u.uOpen.value = openNow; // the seam splits into the grin, the eyes snap open
        }
        w.head.rotateZ(-0.35); // the head tilts as it comes in
        if (this.watcherFace) {
          // the mask itself looks straight down the lens, tilted (its own head pose would leave it side-on up close)
          w.root.updateMatrixWorld(true);
          this.watcherFace.root.lookAt(this.cam1.position);
          this.watcherFace.root.rotateZ(-0.4 + (atLens ? Math.sin(time * 40) * 0.06 : 0));
        }
        this.ir.intensity = 0.8;
      }
    }

    // ---- the unfolding thing ---------------------------------------------------
    this.tall.root.visible = !!unfold;
    if (unfold) {
      const p = Math.min(1, unfold.t / (unfold.v.durationMs * 0.85));
      const e = unfold.v.variant === 'full' ? Math.floor(p * 7) / 7 + (p * 7 % 1 > 0.85 ? 0.04 : 0) : p; // joint by joint
      this.tall.root.position.set(0.35, 0, -8);
      this.tall.root.lookAt(this.cam1.position.x, 0, this.cam1.position.z);
      this.tall.body.scale.y = 0.32 + 0.68 * Math.min(1, e);
      this.tall.body.rotation.x = 1.25 * (1 - Math.min(1, e)) + 0.05;
      this.tall.head.rotation.set(-0.9 * (1 - e), 0, Math.sin(time * 3) * 0.08 + 0.35 * e);
    }

    // ---- the silhouette in the flashes -----------------------------------------
    // ---- something clinging high in the corner (never announced; you may not even see it) ----
    this.cling.root.visible = !!cling;
    if (cling) {
      // spread down the LEFT wall (the camera hangs on the right, so it sees this wall face-on), feet up near the
      // ceiling, head lower and toward you, and the head turned to stare straight down the lens
      const up = CLING_UP, front = new THREE.Vector3(1, 0, 0), right = new THREE.Vector3().crossVectors(up, front);
      this.cling.root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, front));
      this.cling.root.position.set(-1.18, 2.08, -3.3).addScaledVector(up, -1.65);
      this.cling.root.updateMatrixWorld(true);
      this.cling.head.lookAt(this.cam1.position);
      this.cling.head.rotateZ(0.5 + Math.sin(time * 0.8) * 0.12);
    }

    this.shadow.root.visible = !!silhouette;
    if (silhouette) {
      this.shadow.root.position.set(-0.2, 0, -8.5);
      this.shadow.root.lookAt(this.cam1.position.x, 0, this.cam1.position.z);
    }

    // ---- the crawler -----------------------------------------------------------
    // Before the hit it comes down the corridor (take 0 upside down on the ceiling, 1 low on the floor, 2 sideways on
    // the left wall). On the hit it rushes the lens from wherever it is and holds there, mouth open, face filling the
    // screen (take 0 upside down, 1 upright, 2 on its side).
    const c = this.crawler;
    c.root.visible = false;
    if (crawl) {
      c.root.visible = true;
      const s = crawl.t / 1000;
      const ct = crawl.v.take;
      if (!(hitting && crawl.t >= CRAWL_HIT) || crawl.v.variant !== 'full') {
        const p = Math.min(1, crawl.t / CRAWL_HIT);
        const z = -23 + 14 * p;
        if (ct === 1) { c.root.position.set(-0.1, 0, z); c.root.rotation.set(0, Math.PI, 0); }
        else if (ct === 2) { c.root.position.set(-CORRIDOR.width / 2 + 0.05, 1.5, z); c.root.rotation.set(0, Math.PI, -Math.PI / 2); }
        else { c.root.position.set(0.1, CORRIDOR.height, z); c.root.rotation.set(0, Math.PI, Math.PI); }
        poseCrawler(c, s, 0.4 + 0.6 * p);
        if (this.crawlerFace) {
          this.crawlerFace.root.rotation.set(0, Math.PI, Math.PI);
          const u = this.crawlerFace.uniforms; u.uJaw.value = 0.2 + 0.3 * p; u.uGrin.value = 0.5; u.uSpread.value = 0.6;
        }
        c.root.updateMatrixWorld(true);
        c.head.getWorldPosition(this.lastHead);
      } else {
        // the rush: from where its head was to right in front of the lens, rearing, jaw dropping open
        if (!this.hitFrom) this.hitFrom = this.lastHead.clone();
        c.root.position.copy(this.cam1.position);
        c.root.rotation.set(0, 0, 0);
        c.root.lookAt(this.cam1.position.clone().add(forward));
        c.root.rotateX(-0.25);
        poseCrawler(c, s, 1, 1);
        c.jaw.rotation.x = 0.4 + 0.7 * rushE + (atLens ? 0.4 * Math.min(1, holdT / 600) : 0);
        if (this.crawlerFace) {
          const u = this.crawlerFace.uniforms;
          u.uJaw.value = atLens ? gape(holdT) : 0.4 + 0.5 * rushE; u.uGrin.value = atLens ? widen(holdT) : 0.6 + 0.4 * rushE; u.uSpread.value = 1;
          u.uOpen.value = openNow;
        }
        c.root.updateMatrixWorld(true);
        const headAt = new THREE.Vector3(); c.head.getWorldPosition(headAt);
        const lens = this.cam1.position.clone().add(forward.clone().multiplyScalar(0.42));
        const want = this.hitFrom.clone().lerp(lens, rushE);
        c.root.position.add(want.sub(headAt));
        if (this.crawlerFace) {
          // aim the face straight into the lens: upside down from the ceiling, upright from the floor, on its side from the wall
          c.root.updateMatrixWorld(true);
          this.crawlerFace.root.lookAt(this.cam1.position);
          const roll = ct === 1 ? 0 : ct === 2 ? Math.PI / 2 : Math.PI;
          this.crawlerFace.root.rotateZ(roll + (atLens ? Math.sin(time * 30) * 0.07 : 0));
        }
        this.ir.intensity = 1.8;
      }
    } else if (cam2) {
      // on camera 2: it is on the ceiling right above camera 1, and at the end it turns its head
      c.root.visible = true;
      c.root.position.set(0.15, CORRIDOR.height, -5.5);
      c.root.rotation.set(0, Math.PI + 0.3, Math.PI);
      poseCrawler(c, time, 0, 0.6);
      if (this.crawlerFace) this.crawlerFace.root.rotation.set(0, Math.PI, Math.PI);
      c.head.rotation.set(0, cam2.t > 2300 ? Math.min(1, (cam2.t - 2300) / 400) * 0.9 : 0, cam2.t > 2300 ? 0.5 : 0);
    }

    // ---- the standoff: the Watcher a metre from the lens, blank, puzzled; then the crawler takes it -------------
    const standoff = this.active('standoff'), snatch = this.active('snatch');
    if (standoff || snatch) {
      const st = standoff ? standoff.t : 3100;
      const spot = this.cam1.position.clone().add(forward.clone().multiplyScalar(0.95));
      w.root.visible = true;
      w.root.scale.setScalar(1);
      w.root.position.set(spot.x, this.cam1.position.y - 2.2 * 1.02 + 0.05, spot.z);
      w.root.rotation.set(0, 0, 0);
      w.root.lookAt(this.cam1.position.x, w.root.position.y, this.cam1.position.z);
      w.root.rotateX(0.16); // leaning in toward the lens: the face comes close, the body falls away into the dark
      this.ir.intensity = 1.5;
      // poker-faced: the head tilts slowly one way, holds, then the other, with a small twitch now and then
      const tilt = 0.32 * Math.sin(st / 1000 * 1.1) + (Math.sin(st / 1000 * 7.3) > 0.97 ? 0.08 : 0);
      w.head.rotation.set(0.04, 0, tilt);
      w.body.scale.y = 1 + Math.sin(time * 1.3) * 0.004;
      if (this.watcherFace) {
        const u = this.watcherFace.uniforms;
        u.uJaw.value = 0.04; u.uGrin.value = 0.3; u.uSpread.value = 0.2; u.uEyes.value = 1; u.uOpen.value = 1;
        w.root.updateMatrixWorld(true);
        this.watcherFace.root.lookAt(this.cam1.position);
        this.watcherFace.root.rotateZ(tilt * 0.6);
      }
      if (snatch) {
        // 0-120 ms the crawler drops from the ceiling onto its head, mouth open; a beat; then 150-400 ms it drags it
        // away down the corridor into the dark
        const drop = Math.min(1, snatch.t / 120), e = Math.pow(Math.max(0, snatch.t - 150) / 250, 2);
        w.root.updateMatrixWorld(true);
        const head = new THREE.Vector3(); w.head.getWorldPosition(head);
        c.root.visible = true;
        c.root.position.copy(this.cam1.position);
        c.root.rotation.set(0, 0, 0);
        c.root.lookAt(this.cam1.position.clone().add(forward));
        c.root.rotateX(-0.6);
        poseCrawler(c, time * 3, 1, 1);
        c.jaw.rotation.x = 1.1;
        c.root.updateMatrixWorld(true);
        const cHead = new THREE.Vector3(); c.head.getWorldPosition(cHead);
        const want = head.clone().add(new THREE.Vector3(0, 0.16 + 0.9 * (1 - drop), 0)).add(forward.clone().multiplyScalar(0.12));
        c.root.position.add(want.sub(cHead));
        const drag = forward.clone().multiplyScalar(3.2 * e).add(new THREE.Vector3(0, 0.35 * e, 0));
        c.root.position.add(drag);
        w.root.position.add(drag);
        w.root.rotateX(-0.8 * e);
        w.head.rotation.z += 0.7 * drop;
        if (this.crawlerFace) {
          c.root.updateMatrixWorld(true);
          this.crawlerFace.root.lookAt(this.cam1.position);
          this.crawlerFace.root.rotateZ(Math.PI);
          const u = this.crawlerFace.uniforms; u.uJaw.value = 1; u.uGrin.value = 1.2; u.uOpen.value = 1;
        }
        this.ir.intensity = 1.6;
      } else if (!standoff) w.root.visible = false;
    }

    // ---- ambush: the crawler hanging right in front of the camera on screen (upside down, mouth open) ----------
    const lensCam = cam;
    const lensF = new THREE.Vector3(); lensCam.getWorldDirection(lensF);
    if (ambC) {
      c.root.visible = true;
      c.root.position.copy(lensCam.position);
      c.root.rotation.set(0, 0, 0);
      c.root.lookAt(lensCam.position.clone().add(lensF));
      c.root.rotateX(-0.25);
      poseCrawler(c, time, 1, 1);
      c.jaw.rotation.x = 1.1;
      if (this.crawlerFace) { const u = this.crawlerFace.uniforms; u.uJaw.value = gape(ambC.t); u.uGrin.value = widen(ambC.t); u.uSpread.value = 1; u.uOpen.value = 0.1 + 0.9 * cut(ambC.t); }
      c.root.updateMatrixWorld(true);
      const headAt = new THREE.Vector3(); c.head.getWorldPosition(headAt);
      c.root.position.add(lensCam.position.clone().add(lensF.clone().multiplyScalar(0.42)).sub(headAt));
      if (this.crawlerFace) {
        c.root.updateMatrixWorld(true);
        this.crawlerFace.root.lookAt(lensCam.position);
        this.crawlerFace.root.rotateZ(Math.PI + Math.sin(time * 30) * 0.07);
      }
      this.ir.position.copy(lensCam.position); this.ir.intensity = 1.8;
    }

    // ---- the face in the dark --------------------------------------------------
    const face = this.face;
    const faceObj = face ? face.root : this.fallbackFace;
    if (face) this.fallbackFace.visible = false;
    faceObj.visible = !!lowlight;
    if (lowlight) {
      // take 0: it is right there in the dark, smiling, and lunges the last stretch.
      // take 1: the image creeps up on an EMPTY corridor; on the hit it comes in from the right, out of nowhere.
      const full = lowlight.v.variant === 'full';
      const rushing = full && !!hitting && lowlight.t >= FACE_HIT;
      const lt = lowlight.v.take;
      const restDist = full ? 0.95 : 1.4;
      let p: THREE.Vector3;
      if (rushing) {
        const from = lt === 1
          ? this.cam1.position.clone().add(forward.clone().multiplyScalar(1.6)).add(new THREE.Vector3(1.0, -0.15, 0))
          : this.cam1.position.clone().add(forward.clone().multiplyScalar(restDist));
        p = from.lerp(this.cam1.position.clone().add(forward.clone().multiplyScalar(0.3)), rushE);
      } else p = this.cam1.position.clone().add(forward.clone().multiplyScalar(restDist));
      faceObj.visible = !(lt === 1 && full && !rushing);
      faceObj.position.set(p.x, p.y - 0.03, p.z);
      faceObj.lookAt(this.cam1.position);
      faceObj.rotateZ(rushing ? 0.38 + (atLens ? Math.sin(time * 45) * 0.05 : 0) : 0.18 + Math.sin(time * 0.6) * 0.03); // the head tilts as it lunges
      if (face) {
        // it is smiling at you in the dark, wider as the image creeps up; then the grin splits open
        const u = face.uniforms, reveal = Math.min(1, lowlight.t / FACE_HIT);
        u.uGrin.value = rushing ? (atLens ? widen(holdT) : 0.6 + 0.4 * rushE) : 0.35 + 0.65 * reveal;
        u.uOpen.value = rushing ? openNow : 1;
        u.uSpread.value = rushing ? 1 : 0.5 * reveal;
        u.uJaw.value = rushing ? (atLens ? 0.75 * gape(holdT) : 0.3 * rushE) : 0.06 + Math.sin(time * 0.9) * 0.02;
      }
      this.ir.intensity = 1.2;
    }
    if (ambF) {
      // no warning: it is simply there, at the lens, grinning, head tilted
      faceObj.visible = true;
      const p = lensCam.position.clone().add(lensF.clone().multiplyScalar(0.3));
      faceObj.position.set(p.x, p.y - 0.03, p.z);
      faceObj.lookAt(lensCam.position);
      faceObj.rotateZ(-0.34 + Math.sin(time * 45) * 0.05);
      if (face) { const u = face.uniforms; u.uGrin.value = widen(ambF.t); u.uSpread.value = 1; u.uJaw.value = 0.75 * gape(ambF.t); u.uOpen.value = 0.1 + 0.9 * cut(ambF.t); }
      this.ir.position.copy(lensCam.position); this.ir.intensity = 1.3;
    }

    // ---- post ------------------------------------------------------------------
    const u = this.post.uniforms;
    u.uTime!.value = time;
    let gain = 1.45, noise = 0.075;
    if (lowlight && lowlight.t < FACE_HIT) {
      // the camera gains up in the dark: grain grows, and slowly there is something there
      const r = Math.min(1, Math.max(0, (lowlight.t - 300) / (FACE_HIT - 400)));
      gain = 0.05 + 1.25 * Math.pow(r, 1.6);
      noise = 0.1 + 0.25 * r;
    } else if (lowlight) { gain = 1.5; noise = 0.18; }
    if (hitting || ambush) { gain = Math.max(gain, 1.6); noise = 0.17; }
    if (cam2 || room) noise += 0.05;
    u.uGain!.value = gain;
    u.uNoise!.value = noise;
    u.uMono!.value = cam2 || room ? 1 : 0;   // the other security cameras are grey
    const tear = glitch ? 1 : blackout && blackout.t < 90 ? 0.8 : cam2 && (cam2.t < 250 || cam2.t > cam2.v.durationMs - 300) ? 1 : (!this.locked && Math.sin(time * 0.37) > 0.995 ? 0.25 : 0);
    u.uGlitch!.value = tear;
    u.uBlack!.value = blackout && blackout.t > 60 ? 1 : 0;
    u.uScare!.value = hitting || ambush ? 1 : 0;
    u.uScareT!.value = hitting ? hitT / 1000 : 0;
    // one red frame (two at most) on the hit: it rides on the flash the Horror Agent's limiter let through
    u.uRed!.value = ((hitting && atLens) || ambush) && flashT < 75 ? 1 : 0;
    // the radiant pulse: the WHOLE screen (not just the feed) blazes with light, then fades. It only ever rides on a
    // flash the Horror Agent's limiter let through (max 3 per second), so repeated surges pulse, never strobe.
    const rad = this.active('radiance');
    const glow = rad && rad.v.variant === 'full' && flashT < 320 ? (flashT < 40 ? flashT / 40 : Math.pow(1 - (flashT - 40) / 280, 1.6)) : 0;
    // only on the page while it glows: an idle full-screen layer would still cost the compositor every frame
    this.radiance.style.display = glow > 0 ? 'block' : 'none';
    this.radiance.style.opacity = glow.toFixed(3);

    // ---- HUD and full-screen takeover -------------------------------------------
    const takeover = !!hitting || !!ambush;
    this.screen.classList.toggle('feed-takeover', !!takeover);
    this.hud.dataset.cam = room ? room.l.label.slice(-2) : cam2 ? '02' : '01';
    const tag = this.hud.querySelector('.feed-tag');
    const tagText = room ? room.l.tag : 'SUBLEVEL 3 · EAST';
    if (tag && tag.textContent !== tagText) tag.textContent = tagText;
    this.hud.dataset.lowlight = lowlight && lowlight.t < FACE_HIT ? '1' : '0';

    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.scene, cam);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCam);
  }
}
