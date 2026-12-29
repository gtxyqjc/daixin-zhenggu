import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { GameEvent, LevelDef, SessionState, Vec3 } from '../game/types';
import { createCameraRig } from './cameraRig';
import { createCharacters } from './characters';
import { createCity } from './city';
import { createFx } from './fx';
import { createHands } from './hands';
import { createLighting } from './lighting';
import { createMaterials } from './materials';
import { createOffice } from './office';
import { createProjectiles, crumpledBallGeometry } from './projectiles';
import { createProps } from './props';

/** Client-space (CSS px) position of a projected world point. */
export interface ScreenPoint {
  x: number;
  y: number;
  /** Inside the viewport (and in front of the camera). */
  onScreen: boolean;
}

export interface Stage {
  /** Re-reads the canvas size; call on window resize / orientation change. */
  resize(): void;
  /** Draws one frame. `alpha` interpolates projectiles between prevPos and pos; `events` are this frame's events. */
  render(state: Readonly<SessionState>, alpha: number, events: readonly GameEvent[]): void;
  /** Hold spot id under a client-space point (pointer event clientX/clientY), or null. */
  pickHoldSpot(clientX: number, clientY: number): string | null;
  /** Projects a world point to client space for DOM overlays; null when behind the camera. */
  projectToScreen(p: Vec3): ScreenPoint | null;
  /** Current watcher head position in world space (follows animation, e.g. walking away), or null. */
  watcherHead?(watcherId: string): Vec3 | null;
  /** Renderer stats for the last frame (draw calls, triangles) and the current pixel ratio. */
  stats?(): { calls: number; triangles: number; pixelRatio: number };
  /** Rebuilds the room, props and camera for another level. */
  setLevel(level: LevelDef): void;
  dispose(): void;
}

/** Portrait aspect the level layouts are composed for. */
export const DESIGN_ASPECT = 9 / 16;

/** Vertical FOV (deg) that keeps the design aspect's horizontal FOV on screens taller than 9:16. */
export function fovForAspect(fovY: number, aspect: number): number {
  if (aspect >= DESIGN_ASPECT) return fovY;
  const halfY = THREE.MathUtils.degToRad(fovY) / 2;
  return THREE.MathUtils.radToDeg(2 * Math.atan((Math.tan(halfY) * DESIGN_ASPECT) / aspect));
}

/** Extra screen-space slack (CSS px) around hold spots so small props stay easy to press on a phone. */
const PICK_SLACK_PX = 26;

export function createStage(canvas: HTMLCanvasElement, initial: LevelDef): Stage {
  let level = initial;
  const cores = navigator.hardwareConcurrency || 4;
  let maxDpr = cores <= 4 ? 1.5 : 2;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Neutral keeps the toy colors saturated (ACES/AgX wash them toward grey).
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#dfeef8', 60, 520);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = 0.22;
  pmrem.dispose();

  let player = level.player;
  const camera = new THREE.PerspectiveCamera(player.fovY, 1, 0.05, 700);
  const eye = new THREE.Vector3(player.eye.x, player.eye.y, player.eye.z);
  camera.position.copy(eye);
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');

  const mats = createMaterials();
  const ballGeometry = crumpledBallGeometry();
  let lighting = createLighting(scene, level, 1024);
  let city = createCity(scene, eye);
  let office = createOffice(scene, level, mats);
  let props = createProps(scene, level, mats);
  let characters = createCharacters(scene, level);
  let hands = createHands(scene, level, mats, ballGeometry);
  const projectiles = createProjectiles(scene, mats, ballGeometry);
  let fx = createFx(scene, level);
  const rig = createCameraRig(scene, camera, level);
  const fxCtx = { headPosition: (id: string, out: THREE.Vector3) => characters.headPosition(id, out) };

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const sphere = new THREE.Sphere();
  const tmp = new THREE.Vector3();
  const tmp2 = new THREE.Vector3();
  const bagMouth = new THREE.Vector3();
  let lastNow = performance.now();
  let elapsed = 0;
  let lastState: Readonly<SessionState> | null = null;
  let lastSimTime = 0;
  let viewportH = 800;
  // Adaptive resolution: drop the pixel ratio if frames are consistently slow.
  let perfAcc = 0;
  let perfFrames = 0;

  function resize(): void {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(w, h, false);
    viewportH = h * renderer.getPixelRatio();
    camera.aspect = w / h;
    camera.fov = fovForAspect(player.fovY, camera.aspect);
    rig.setBaseFov(camera.fov);
    camera.updateProjectionMatrix();
  }

  function resetTransient(): void {
    props.reset();
    characters.reset();
    hands.reset();
    projectiles.reset();
    fx.reset();
    rig.reset();
  }

  // DEV-ONLY-SCENE-DEBUG (remove before finishing)
  function devState(state: Readonly<SessionState>): Readonly<SessionState> {
    const q = new URLSearchParams(location.search);
    if (!q.has('pose') && !q.has('watch') && !q.has('sus')) return state;
    const s = { ...state, watchers: state.watchers.map((w) => ({ ...w })) } as SessionState;
    const pose = q.get('pose');
    if (pose) {
      s.pose = pose as SessionState['pose'];
      if (pose === 'holding') s.hold = { spotId: level.holdSpots[0].id, progress: 0.4 };
    }
    if (q.has('sus')) s.suspicion = Number(q.get('sus'));
    for (const part of (q.get('watch') ?? '').split(',').filter(Boolean)) {
      const [id, st, mood] = part.split(':');
      const w = s.watchers.find((x) => x.id === id);
      const def = level.watchers.find((x) => x.id === id);
      if (!w || !def) continue;
      w.state = st as typeof w.state;
      if (st === 'looking') {
        w.headYaw = def.lookAtPlayer ? Math.atan2(def.head.x - level.player.seat.x, def.head.z - level.player.seat.z) : def.busyYaw + Math.sin(elapsed * 2.5) * def.lookSweep;
        w.headPitch = 0;
        w.seesPlayer = true;
      }
      if (st === 'warning') w.warning = (elapsed * 0.5) % 1;
      if (mood) w.mood = mood as typeof w.mood;
    }
    return s;
  }

  function render(rawState: Readonly<SessionState>, alpha: number, events: readonly GameEvent[]): void {
    const state = devState(rawState);
    const now = performance.now();
    const realDt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    elapsed += realDt;
    if (rawState !== lastState || state.time < lastSimTime - 1e-3) {
      if (lastState) resetTransient();
      lastState = rawState;
    }
    // Animate with simulation time while playing so app-side slow motion slows the world too.
    const simDt = state.time - lastSimTime;
    lastSimTime = state.time;
    const dt = state.phase === 'playing' ? THREE.MathUtils.clamp(simDt, 0, 0.1) : realDt;

    for (const e of events) {
      props.onEvent(e);
      characters.onEvent(e);
      hands.onEvent(e);
      fx.onEvent(e, fxCtx);
      rig.onEvent(e);
      if (e.type === 'levelComplete') fx.confettiShower(camera);
    }

    // DEV-ONLY-SCENE-DEBUG (remove before finishing)
    const dayParam = new URLSearchParams(location.search).get('day');
    const day = dayParam !== null ? Number(dayParam) : state.dayProgress;
    lighting.update(day);
    city.update(lighting.cityLights, lighting.horizon, day);
    (scene.fog as THREE.Fog).color.copy(lighting.horizon);
    office.update(dt, lighting.lamp);
    props.update(state, dt, elapsed);
    characters.update(state.watchers, { dt, time: elapsed, camera, phase: state.phase, caughtBy: state.caughtBy });
    const spot = state.hold?.spotId ?? level.holdSpots[0]?.id;
    hands.update(state, dt, elapsed, spot ? props.holdSpotMouth(spot, bagMouth) : null);
    if (hands.munched) fx.crumbs(hands.munched);
    projectiles.update(state, alpha, camera, dt);
    rig.update(state, realDt, elapsed, projectiles.focus, day);
    // DEV-ONLY-SCENE-DEBUG (remove before finishing)
    const camParam = new URLSearchParams(location.search).get('cam');
    if (camParam) {
      const [cx, cy, cz, cyaw, cpitch, cfov] = camParam.split(',').map(Number);
      camera.position.set(cx, cy, cz);
      camera.rotation.set(cpitch, cyaw, 0, 'YXZ');
      camera.fov = cfov || camera.fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    }
    fx.update(state, dt, camera, viewportH);
    renderer.render(scene, camera);

    perfAcc += realDt;
    perfFrames++;
    if (perfAcc > 2.5) {
      const avg = perfAcc / perfFrames;
      if (avg > 0.024 && maxDpr > 1.25 && elapsed > 4) {
        maxDpr = Math.max(1.25, maxDpr - 0.25);
        resize();
      }
      perfAcc = 0;
      perfFrames = 0;
    }
  }

  function pickHoldSpot(clientX: number, clientY: number): string | null {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    camera.updateMatrixWorld();
    raycaster.setFromCamera(ndc, camera);
    let best: string | null = null;
    let bestScore = Infinity;
    for (const s of level.holdSpots) {
      if (lastState && (lastState.holdProgress[s.id] ?? 0) >= 1) continue;
      sphere.center.set(s.position.x, s.position.y, s.position.z);
      const dist = sphere.center.distanceTo(camera.position);
      // World radius that covers at least PICK_SLACK_PX on screen around the spot.
      const pxPerUnit = rect.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * dist);
      sphere.radius = Math.max(s.pickRadius * 1.25, s.pickRadius + PICK_SLACK_PX / pxPerUnit);
      if (!raycaster.ray.intersectSphere(sphere, tmp)) continue;
      const miss = raycaster.ray.distanceSqToPoint(sphere.center);
      if (miss < bestScore) {
        bestScore = miss;
        best = s.id;
      }
    }
    return best;
  }

  function projectToScreen(p: Vec3): ScreenPoint | null {
    camera.updateMatrixWorld();
    tmp.set(p.x, p.y, p.z);
    tmp2.copy(tmp).applyMatrix4(camera.matrixWorldInverse);
    if (tmp2.z > -camera.near) return null;
    tmp.project(camera);
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + ((tmp.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - tmp.y) / 2) * rect.height,
      onScreen: Math.abs(tmp.x) <= 1 && Math.abs(tmp.y) <= 1,
    };
  }

  function watcherHead(id: string): Vec3 | null {
    const h = characters.headPosition(id, tmp);
    return h ? { x: h.x, y: h.y, z: h.z } : null;
  }

  function stats() {
    return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, pixelRatio: renderer.getPixelRatio() };
  }

  function setLevel(next: LevelDef): void {
    if (next.id === level.id) return;
    lighting.dispose();
    city.dispose();
    office.dispose();
    props.dispose();
    characters.dispose();
    hands.dispose();
    fx.dispose();
    level = next;
    player = level.player;
    eye.set(player.eye.x, player.eye.y, player.eye.z);
    camera.position.copy(eye);
    camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
    lighting = createLighting(scene, level, 1024);
    city = createCity(scene, eye);
    office = createOffice(scene, level, mats);
    props = createProps(scene, level, mats);
    characters = createCharacters(scene, level);
    hands = createHands(scene, level, mats, ballGeometry);
    fx = createFx(scene, level);
    rig.setLevel(level);
    lastState = null;
    lastSimTime = 0;
    projectiles.reset();
    resize();
  }

  function dispose(): void {
    rig.dispose();
    fx.dispose();
    projectiles.dispose();
    hands.dispose();
    characters.dispose();
    props.dispose();
    office.dispose();
    city.dispose();
    lighting.dispose();
    ballGeometry.dispose();
    mats.disposer.dispose();
    envTarget.dispose();
    renderer.dispose();
  }

  resize();
  // DEV-ONLY-SCENE-DEBUG (remove before finishing)
  (window as unknown as { __stage: unknown }).__stage = { scene, renderer, camera, lighting, THREE };
  if (location.search.includes('shot')) {
    const s = document.createElement('style');
    s.textContent = '#ui, #fx { display: none !important; }';
    document.head.appendChild(s);
  }
  return { resize, render, pickHoldSpot, projectToScreen, watcherHead, stats, setLevel, dispose };
}
