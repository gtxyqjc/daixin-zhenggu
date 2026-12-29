import * as THREE from 'three';
import type { GameEvent, LevelDef, Phase, WarningCue, WatcherDef, WatcherKind, WatcherState } from '../game/types';
import { capsule, cylinder, Disposer, MeshBuilder, sphere, torus, xf } from './builder';
import { PALETTE as P } from './palette';
import { RigBuilder, solveTwoBone, type Rig } from './rig';
import {
  bubbleAtlas,
  bubbleCell,
  faceAtlas,
  faceCellRect,
  FACE_ATLAS,
  type BubbleIcon,
  type FaceExpr,
  type FaceStyle,
} from './textures';

/**
 * Procedural chibi watchers (big head, rounded body, rigid-skinned to one draw call each), sized to the level's
 * head targets. Driven by WatcherState (body/head yaw, pitch, state, mood, bubble, pathT) plus event reactions:
 * hit (head jolt, rub, hurt face), warning cues (cough, sip, stretch, lean back), caught (angry point).
 * Each watcher also owns a billboard bubble and a floor view cone shown while looking.
 */

export interface FrameInfo {
  dt: number;
  time: number;
  camera: THREE.Camera;
  phase: Phase;
  caughtBy: string | null;
}

export interface Characters {
  update(watchers: readonly WatcherState[], frame: FrameInfo): void;
  onEvent(e: GameEvent): void;
  /** Current world head center (for FX). */
  headPosition(watcherId: string, out: THREE.Vector3): THREE.Vector3 | null;
  reset(): void;
  dispose(): void;
}

const PI = Math.PI;

interface Spec {
  style: FaceStyle;
  headR: number;
  /** Head center above the neck joint. */
  headLift: number;
  torsoW: number;
  torsoH: number;
  torsoD: number;
  hipY: number;
  hipZ: number;
  neck: number;
  upper: number;
  fore: number;
  armR: number;
  shoulderX: number;
  thigh: number;
  shin: number;
  legR: number;
  hipX: number;
  top: string;
  topDark: string;
  pants: string;
  shoe: string;
}

const BOSS: Spec = {
  style: 'boss',
  headR: 0.19,
  headLift: 0.18,
  torsoW: 0.5,
  torsoH: 0.5,
  torsoD: 0.32,
  hipY: 0.56,
  hipZ: 0.04,
  neck: 0.03,
  upper: 0.23,
  fore: 0.22,
  armR: 0.062,
  shoulderX: 0.28,
  thigh: 0.27,
  shin: 0.25,
  legR: 0.075,
  hipX: 0.12,
  top: P.bossSuit,
  topDark: P.bossSuitDark,
  pants: P.bossSuitDark,
  shoe: P.shoe,
};

const COWORKER: Spec = {
  style: 'coworker',
  headR: 0.165,
  headLift: 0.16,
  torsoW: 0.38,
  torsoH: 0.46,
  torsoD: 0.25,
  hipY: 0.53,
  hipZ: 0.12,
  neck: 0.03,
  upper: 0.26,
  fore: 0.25,
  armR: 0.05,
  shoulderX: 0.215,
  thigh: 0.25,
  shin: 0.26,
  legR: 0.062,
  hipX: 0.095,
  top: P.hoodie,
  topDark: P.hoodieDark,
  pants: '#4a5368',
  shoe: '#f4f4f4',
};

/** Face patch extents on the head sphere. */
const FACE_HALF_WIDTH = 0.95;
const FACE_THETA0 = PI / 2 - 0.75;
const FACE_THETA_LEN = 1.35;

/** Direction (unit, head-local, front = -Z) of a feature drawn at canvas fraction (cu, cv) of a face cell. */
function faceDir(cu: number, cv: number): THREE.Vector3 {
  const k = FACE_ATLAS.inset;
  const up = (cu - k) / (1 - 2 * k);
  const vp = (1 - cv - k) / (1 - 2 * k);
  const phi = (3 * PI) / 2 - FACE_HALF_WIDTH + up * 2 * FACE_HALF_WIDTH;
  const theta = FACE_THETA0 + (1 - vp) * FACE_THETA_LEN;
  return new THREE.Vector3(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta));
}

/** Rotation that turns +Z toward `dir`. */
function lookRot(dir: THREE.Vector3): THREE.Euler {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize());
  return new THREE.Euler().setFromQuaternion(q, 'YXZ');
}

function buildBody(spec: Spec, skin: string): { rig: RigBuilder; faceStart: number; faceCount: number } {
  const s = spec;
  const rig = new RigBuilder(
    [
      { name: 'root', parent: null, pos: [0, 0, 0] },
      { name: 'hips', parent: 'root', pos: [0, s.hipY, s.hipZ] },
      { name: 'spine', parent: 'hips', pos: [0, 0.04, 0] },
      { name: 'head', parent: 'spine', pos: [0, s.torsoH + s.neck, 0] },
      { name: 'armL', parent: 'spine', pos: [-s.shoulderX, s.torsoH - 0.07, 0] },
      { name: 'foreL', parent: 'armL', pos: [0, -s.upper, 0] },
      { name: 'armR', parent: 'spine', pos: [s.shoulderX, s.torsoH - 0.07, 0] },
      { name: 'foreR', parent: 'armR', pos: [0, -s.upper, 0] },
      { name: 'thighL', parent: 'hips', pos: [-s.hipX, 0, 0] },
      { name: 'shinL', parent: 'thighL', pos: [0, -s.thigh, 0] },
      { name: 'thighR', parent: 'hips', pos: [s.hipX, 0, 0] },
      { name: 'shinR', parent: 'thighR', pos: [0, -s.thigh, 0] },
    ],
    FACE_ATLAS.whiteUv,
  );

  // Hips / pelvis.
  rig.on('hips').box(s.torsoW * 0.92, 0.16, s.torsoD * 1.02, s.pants, xf(0, 0.0, 0), 0.07);

  // Torso.
  const t = rig.on('spine');
  if (s.style === 'boss') {
    t.box(s.torsoW, s.torsoH, s.torsoD, s.top, xf(0, s.torsoH / 2, 0.02), 0.13);
    t.sphere(0.235, s.top, xf(0, s.torsoH * 0.34, -0.08, 0, 0, 0, 1.0, 0.95, 0.85), 20, 14);
    // Shirt V, tie, lapels, buttons, pocket square.
    t.box(0.13, 0.2, 0.02, P.shirt, xf(0, s.torsoH - 0.1, -s.torsoD / 2 - 0.035, -0.25, 0, 0), 0.01);
    t.box(0.07, 0.05, 0.03, P.tie, xf(0, s.torsoH - 0.035, -s.torsoD / 2 - 0.04), 0.015);
    t.box(0.075, 0.26, 0.02, P.tie, xf(0, s.torsoH - 0.18, -s.torsoD / 2 - 0.075, -0.32, 0, 0), 0.02);
    t.box(0.035, 0.012, 0.02, P.gold, xf(0, s.torsoH - 0.16, -s.torsoD / 2 - 0.09, -0.32, 0, 0), 0.004);
    for (const side of [-1, 1]) t.box(0.05, 0.24, 0.02, s.topDark, xf(side * 0.085, s.torsoH - 0.13, -s.torsoD / 2 - 0.03, -0.2, 0, side * 0.35), 0.01);
    t.sphere(0.016, P.gold, xf(0.04, s.torsoH * 0.3, -0.31));
    t.sphere(0.016, P.gold, xf(0.045, s.torsoH * 0.14, -0.295));
    t.box(0.06, 0.03, 0.02, P.shirt, xf(-0.14, s.torsoH - 0.14, -s.torsoD / 2 - 0.01, 0, 0, 0.3), 0.008);
  } else {
    t.box(s.torsoW, s.torsoH, s.torsoD, s.top, xf(0, s.torsoH / 2, 0), 0.1);
    // Hood bunched behind the neck, drawstrings, pocket, lanyard and badge.
    t.add(torus(0.11, 0.045, 8, 20), s.topDark, xf(0, s.torsoH - 0.02, 0.07, PI / 2 - 0.5, 0, 0));
    for (const side of [-1, 1]) t.add(cylinder(0.006, 0.006, 0.12, 5), '#f4f4f4', xf(side * 0.04, s.torsoH - 0.1, -s.torsoD / 2 - 0.012));
    t.box(0.22, 0.1, 0.02, s.topDark, xf(0, s.torsoH * 0.25, -s.torsoD / 2 - 0.004), 0.02);
    t.box(0.012, 0.2, 0.01, P.lanyard, xf(-0.05, s.torsoH - 0.09, -s.torsoD / 2 - 0.02, 0, 0, -0.25));
    t.box(0.012, 0.2, 0.01, P.lanyard, xf(0.05, s.torsoH - 0.09, -s.torsoD / 2 - 0.02, 0, 0, 0.25));
    t.box(0.06, 0.08, 0.01, P.badge, xf(0, s.torsoH - 0.22, -s.torsoD / 2 - 0.022), 0.006);
    t.box(0.04, 0.015, 0.012, '#5b8de0', xf(0, s.torsoH - 0.195, -s.torsoD / 2 - 0.025));
  }
  for (const side of [-1, 1]) t.sphere(s.armR * 1.35, s.top, xf(side * (s.shoulderX - 0.01), s.torsoH - 0.07, 0));
  t.cyl(0.055, 0.06, s.neck + 0.04, skin, xf(0, s.torsoH + s.neck / 2, 0), 12);

  // Head.
  const h = rig.on('head');
  const r = s.headR;
  const c = s.headLift;
  const headScale = s.style === 'boss' ? new THREE.Vector3(1.06, 0.97, 1.0) : new THREE.Vector3(1.04, 1.0, 1.0);
  const headM = xf(0, c, 0, 0, 0, 0, headScale.x, headScale.y, headScale.z);
  h.add(sphere(r, 28, 20), skin, headM);
  const faceStart = h.vertexCount;
  h.add(
    new THREE.SphereGeometry(r * 1.004, 24, 16, (3 * PI) / 2 - FACE_HALF_WIDTH, FACE_HALF_WIDTH * 2, FACE_THETA0, FACE_THETA_LEN),
    '#ffffff',
    headM,
    { keepUv: true, uvRect: faceCellRect('normal') },
  );
  const faceCount = h.vertexCount - faceStart;
  const onHead = (dir: THREE.Vector3, lift = 1) => dir.clone().multiplyScalar(r * lift).multiply(headScale).add(new THREE.Vector3(0, c, 0));
  // Ears and nose.
  for (const side of [-1, 1]) h.add(sphere(1, 12, 8), skin, xf(side * r * 1.02, c - r * 0.05, 0.0, 0, 0, 0, r * 0.22, r * 0.3, r * 0.18));
  const nose = onHead(faceDir(0.5, 0.6), 1.0);
  h.add(sphere(r * 0.13, 10, 8), P.skinShade, xf(nose.x, nose.y, nose.z));

  if (s.style === 'boss') {
    // Bald dome with a horseshoe of hair and three heroic comb-over strands.
    h.add(new THREE.SphereGeometry(r * 1.035, 24, 10, PI / 2 - 2.05, 4.1, 1.18, 0.62), P.hairGrey, headM);
    for (let i = 0; i < 3; i++) {
      const a = -0.25 + i * 0.25;
      h.add(torus(r * 1.0, 0.0042, 4, 14, 1.1), '#5a524a', xf(a * r * 0.6, c, 0, 0, PI / 2, 0.6, headScale.x, headScale.y, headScale.z));
    }
  } else {
    // Messy black hair: cap, back, bangs and tufts.
    h.add(new THREE.SphereGeometry(r * 1.06, 24, 12, 0, PI * 2, 0, 0.95), P.hairDark, headM);
    h.add(new THREE.SphereGeometry(r * 1.05, 24, 14, PI / 2 - 1.65, 3.3, 0.5, 1.95), P.hairDark, headM);
    for (let i = 0; i < 5; i++) {
      const u = 0.3 + i * 0.1;
      const p = onHead(faceDir(u, 0.12), 1.03);
      h.add(sphere(1, 10, 8), P.hairDark, xf(p.x, p.y, p.z, -0.6, (u - 0.5) * -1.6, 0, r * 0.2, r * 0.13, r * 0.14));
    }
    // Overtime bed-head: a few spiky tufts sticking up and back.
    const tufts: [number, number, number][] = [
      [0.0, 0.15, 0.55],
      [0.55, 0.3, 0.45],
      [-0.6, 0.25, 0.5],
      [0.25, 0.55, 0.4],
      [-0.3, 0.6, 0.35],
      [0.0, -0.25, 0.4],
    ];
    for (const [ax, az, len] of tufts) {
      h.add(new THREE.ConeGeometry(r * 0.09, r * len, 5), P.hairDark, xf(ax * r * 0.5, c + r * 0.98, az * r * 0.6, az * 0.9 + 0.2, 0, -ax * 0.9));
    }
    // 奋斗 headband with a red sun on the forehead and a knot at the back (the hit target).
    const bandTheta = 0.88;
    const bandR = r * 1.075 * Math.sin(bandTheta);
    const bandY = c + r * Math.cos(bandTheta);
    h.add(torus(bandR, 0.018, 6, 30), P.headband, xf(0, bandY, 0, PI / 2, 0, 0, headScale.x, 1, headScale.z));
    h.add(new THREE.CylinderGeometry(0.03, 0.03, 0.006, 16), P.headbandRed, xf(0, bandY, -bandR - 0.012, PI / 2, 0, 0));
    h.sphere(0.024, P.headband, xf(0, bandY - 0.01, bandR + 0.01));
    for (const side of [-1, 1]) h.box(0.035, 0.09, 0.008, P.headband, xf(side * 0.03, bandY - 0.06, bandR + 0.03, 0.35, 0, side * 0.45), 0.004);
    // Thick round glasses aligned with the drawn eyes.
    const frame = P.glassesFrame;
    for (const u of [0.33, 0.67]) {
      const d = faceDir(u, 0.5);
      const p = onHead(d, 1.06);
      const rot = lookRot(d);
      h.add(torus(r * 0.22, r * 0.035, 6, 20), frame, xf(p.x, p.y, p.z, rot.x, rot.y, rot.z));
    }
    const bridge = onHead(faceDir(0.5, 0.48), 1.08);
    h.box(r * 0.2, r * 0.04, r * 0.04, frame, xf(bridge.x, bridge.y, bridge.z));
    for (const side of [-1, 1]) {
      const p = onHead(faceDir(side < 0 ? 0.11 : 0.89, 0.5), 1.04);
      h.box(r * 0.04, r * 0.04, r * 0.75, frame, xf(p.x, p.y, p.z + r * 0.32, 0, side * 0.25, 0));
    }
  }

  // Arms: sleeve, cuff, round hand.
  for (const side of ['L', 'R'] as const) {
    rig.on(`arm${side}`).add(capsule(s.armR, s.upper - s.armR, 4, 10), s.top, xf(0, -s.upper / 2, 0));
    const f = rig.on(`fore${side}`);
    f.add(capsule(s.armR * 0.92, s.fore - s.armR, 4, 10), s.top, xf(0, -s.fore / 2 + 0.01, 0));
    f.cyl(s.armR * 1.02, s.armR * 1.02, 0.03, s.style === 'boss' ? P.shirt : s.topDark, xf(0, -s.fore + 0.03, 0), 12);
    f.add(sphere(s.armR * 1.15, 12, 10), skin, xf(0, -s.fore - s.armR * 0.6, 0, 0, 0, 0, 1, 1.1, 0.9));
    if (s.style === 'boss' && side === 'L') f.cyl(s.armR * 1.05, s.armR * 1.05, 0.02, P.gold, xf(0, -s.fore + 0.055, 0), 12);
  }
  // Legs.
  for (const side of ['L', 'R'] as const) {
    rig.on(`thigh${side}`).add(capsule(s.legR, s.thigh - s.legR * 0.5, 4, 10), s.pants, xf(0, -s.thigh / 2, 0));
    const sh = rig.on(`shin${side}`);
    sh.add(capsule(s.legR * 0.9, s.shin - s.legR, 4, 10), s.pants, xf(0, -s.shin / 2, 0));
    sh.box(s.legR * 2.1, 0.07, s.legR * 3.2, s.shoe, xf(0, -s.shin - 0.01, -s.legR * 0.7), 0.03);
    if (s.style === 'coworker') sh.box(s.legR * 2.15, 0.02, s.legR * 3.25, '#d94b4b', xf(0, -s.shin - 0.035, -s.legR * 0.7), 0.008);
  }
  return { rig, faceStart, faceCount };
}

// ---------------------------------------------------------------------------------------------------------------

const BUBBLE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const BUBBLE_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec2 uCell;
  uniform vec2 uCell2;
  uniform float uFill;
  uniform float uOpacity;
  varying vec2 vUv;
  vec4 cell(vec2 c) {
    vec2 base = vec2(c.x * 0.25, 1.0 - (c.y + 1.0) * 0.5);
    return texture2D(uMap, base + vUv * vec2(0.25, 0.5));
  }
  void main() {
    vec4 a = cell(uCell);
    vec4 b = cell(uCell2);
    float level = 0.27 + uFill * 0.66 + 0.012 * sin(vUv.x * 20.0);
    vec4 c = mix(a, b, step(vUv.y, level));
    if (c.a < 0.01) discard;
    gl_FragColor = vec4(c.rgb, c.a * uOpacity);
    #include <colorspace_fragment>
  }`;

const CONE_VERT = /* glsl */ `
  varying vec3 vP;
  void main() {
    vP = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const CONE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uHalf;
  uniform float uTime;
  varying vec3 vP;
  void main() {
    float r = length(vP.xz);
    float ang = abs(atan(vP.x, -vP.z)) / uHalf;
    float side = smoothstep(1.0, 0.82, ang);
    float edgeLine = smoothstep(0.8, 0.95, ang) * side;
    float fade = (1.0 - smoothstep(0.25, 1.0, r)) * smoothstep(0.02, 0.12, r);
    float ripple = 0.5 + 0.5 * sin(r * 26.0 - uTime * 5.0);
    float a = uOpacity * fade * (side * (0.32 + 0.18 * ripple) + edgeLine * 0.6);
    gl_FragColor = vec4(uColor, a);
    #include <colorspace_fragment>
  }`;

interface Reaction {
  kind: 'hit' | 'cue' | 'spotted' | 'framed';
  cue?: WarningCue;
  t: number;
  dur: number;
}

class Watcher {
  readonly def: WatcherDef;
  readonly spec: Spec;
  readonly rig: Rig;
  private readonly faceUv: THREE.BufferAttribute;
  private readonly faceStart: number;
  private readonly faceCount: number;
  private readonly faceBase: Float32Array;
  private expr: FaceExpr | null = null;
  private blinkTimer = 2 + Math.random() * 2;
  private blinkLeft = 0;
  private reaction: Reaction | null = null;
  private exprOverride: { expr: FaceExpr; left: number } | null = null;
  private standT = 0;
  private walkPhase = 0;
  private yawSmooth: number;
  private lastPathT = 0;
  private typingSeed = Math.random() * 10;
  readonly bubble: THREE.Mesh;
  private readonly bubbleMat: THREE.ShaderMaterial;
  private bubbleIcon: BubbleIcon | null = null;
  private bubblePop = 0;
  private bubbleShow = 0;
  readonly cone: THREE.Mesh;
  private readonly coneMat: THREE.ShaderMaterial;
  private coneShow = 0;
  private readonly doc: THREE.Mesh | null;
  private readonly path: THREE.Vector3[];
  private readonly pathLen: number[];
  private readonly head = new THREE.Vector3();

  constructor(def: WatcherDef, scene: THREE.Scene, material: THREE.Material, bubbleTex: THREE.Texture, disposer: Disposer) {
    this.def = def;
    this.spec = def.kind === 'boss' ? BOSS : COWORKER;
    const { rig, faceStart, faceCount } = buildBody(this.spec, P.skin);
    this.rig = rig.build(material);
    disposer.track(this.rig.mesh.geometry);
    this.rig.mesh.castShadow = true;
    this.rig.mesh.receiveShadow = true;
    disposer.attach(scene, this.rig.mesh);
    this.faceUv = this.rig.mesh.geometry.attributes.uv as THREE.BufferAttribute;
    this.faceStart = faceStart;
    this.faceCount = faceCount;
    // Recover the 0..1 patch UVs from the initial ('normal') atlas rect.
    const rect = faceCellRect('normal');
    this.faceBase = new Float32Array(faceCount * 2);
    for (let i = 0; i < faceCount; i++) {
      this.faceBase[i * 2] = (this.faceUv.getX(faceStart + i) - rect[0]) / rect[2];
      this.faceBase[i * 2 + 1] = (this.faceUv.getY(faceStart + i) - rect[1]) / rect[3];
    }
    this.yawSmooth = def.busyYaw;

    this.bubbleMat = disposer.track(
      new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: bubbleTex },
          uCell: { value: new THREE.Vector2() },
          uCell2: { value: new THREE.Vector2() },
          uFill: { value: 0 },
          uOpacity: { value: 0 },
        },
        vertexShader: BUBBLE_VERT,
        fragmentShader: BUBBLE_FRAG,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.bubble = new THREE.Mesh(disposer.track(new THREE.PlaneGeometry(1, 1)), this.bubbleMat);
    this.bubble.renderOrder = 20;
    this.bubble.frustumCulled = false;
    disposer.attach(scene, this.bubble);

    this.coneMat = disposer.track(
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color('#ffd23f') },
          uOpacity: { value: 0 },
          uHalf: { value: def.view.halfAngle },
          uTime: { value: 0 },
        },
        vertexShader: CONE_VERT,
        fragmentShader: CONE_FRAG,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    const coneGeo = new THREE.CircleGeometry(1, 40, PI / 2 - def.view.halfAngle, def.view.halfAngle * 2);
    coneGeo.rotateX(-PI / 2);
    this.cone = new THREE.Mesh(disposer.track(coneGeo), this.coneMat);
    this.cone.renderOrder = 3;
    this.cone.visible = false;
    disposer.attach(scene, this.cone);

    if (def.kind === 'boss') {
      const b = new MeshBuilder();
      b.box(0.21, 0.004, 0.28, P.paper, xf(0, 0, 0));
      for (let i = 0; i < 6; i++) b.box(0.15, 0.001, 0.008, '#9aa3ad', xf(-0.01, 0.003, -0.1 + i * 0.035));
      b.box(0.05, 0.002, 0.05, '#e2423f', xf(0.06, 0.003, 0.09));
      this.doc = b.build(material);
      disposer.track(this.doc.geometry);
      this.doc.castShadow = true;
      disposer.attach(scene, this.doc);
    } else {
      this.doc = null;
    }

    this.path = [new THREE.Vector3(def.position.x, 0, def.position.z), ...def.awayPath.map((p) => new THREE.Vector3(p.x, 0, p.z))];
    this.pathLen = [0];
    for (let i = 1; i < this.path.length; i++) this.pathLen.push(this.pathLen[i - 1] + this.path[i].distanceTo(this.path[i - 1]));
    this.setExpr(def.kind === 'boss' ? 'reading' : 'focused');
  }

  headPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.head);
  }

  reset(): void {
    this.reaction = null;
    this.exprOverride = null;
    this.standT = 0;
    this.lastPathT = 0;
    this.bubbleShow = 0;
    this.coneShow = 0;
  }

  onEvent(e: GameEvent): void {
    const id = this.def.id;
    switch (e.type) {
      case 'targetHit':
        if (e.watcherId === id) {
          const isHead = e.targetId.toLowerCase().includes('head');
          this.reaction = { kind: 'hit', t: 0, dur: isHead ? 1.6 : 0.9 };
          this.exprOverride = { expr: isHead ? 'hurt' : 'surprised', left: isHead ? 0.8 : 1.0 };
        }
        break;
      case 'watcherWarning':
        if (e.watcherId === id) this.reaction = { kind: 'cue', cue: e.cue, t: 0, dur: this.def.schedule.warning };
        break;
      case 'spotted':
        if (e.watcherId === id) this.exprOverride = { expr: 'surprised', left: 0.45 };
        break;
      case 'framed':
        if (e.blamedWatcherId === id) {
          this.reaction = { kind: 'framed', t: 0, dur: 1.8 };
          this.exprOverride = { expr: 'surprised', left: 1.8 };
        }
        break;
      default:
        break;
    }
  }

  update(w: WatcherState, f: FrameInfo): void {
    const { dt, time } = f;
    const b = this.rig.bones;
    const s = this.spec;
    const boss = this.def.kind === 'boss';
    const caught = f.phase === 'caught' && f.caughtBy === this.def.id;
    if (this.reaction) {
      this.reaction.t += dt;
      if (this.reaction.t >= this.reaction.dur) this.reaction = null;
    }
    const react = this.reaction;

    // --- Position along the lunch path, standing vs seated -------------------------------------------------
    const pathT = THREE.MathUtils.clamp(w.pathT, 0, 1);
    const moving = Math.abs(pathT - this.lastPathT) > 1e-5;
    const goingOut = pathT >= this.lastPathT;
    this.lastPathT = pathT;
    const gone = w.state === 'away' && pathT >= 0.999;
    const wantStand = pathT > 0.002 || (w.state === 'away' && !gone);
    this.standT += ((wantStand ? 1 : 0) - this.standT) * Math.min(1, dt * 6);
    const pos = this.pointAt(pathT, tmpPos);
    let yaw = w.bodyYaw;
    if (moving && this.path.length > 1) {
      const ahead = this.pointAt(THREE.MathUtils.clamp(pathT + (goingOut ? 0.02 : -0.02), 0, 1), tmpAhead);
      const dx = ahead.x - pos.x;
      const dz = ahead.z - pos.z;
      if (dx * dx + dz * dz > 1e-8) yaw = Math.atan2(-dx, -dz);
      this.walkPhase += dt * 9;
    }
    this.yawSmooth = lerpAngle(this.yawSmooth, yaw, Math.min(1, dt * (moving ? 8 : 5)));
    const root = b.root;
    root.position.copy(pos);
    root.rotation.set(0, this.yawSmooth, 0);
    this.rig.mesh.visible = !gone;
    if (this.doc) this.doc.visible = !gone;

    const st = this.standT;
    const walk = moving ? 1 : 0;
    // Hips: seated position vs standing over the feet.
    const standHip = s.thigh + s.shin + 0.05;
    b.hips.position.set(0, THREE.MathUtils.lerp(s.hipY, standHip, st) + Math.abs(Math.sin(this.walkPhase)) * 0.02 * walk, THREE.MathUtils.lerp(s.hipZ, 0, st));
    const swing = Math.sin(this.walkPhase) * 0.55 * walk;
    b.thighL.rotation.set(THREE.MathUtils.lerp(PI / 2 - 0.05, swing, st), 0, 0.04);
    b.thighR.rotation.set(THREE.MathUtils.lerp(PI / 2 - 0.05, -swing, st), 0, -0.04);
    b.shinL.rotation.set(THREE.MathUtils.lerp(-PI / 2 + 0.35, -Math.max(0, -Math.sin(this.walkPhase)) * 0.7 * walk, st), 0, 0);
    b.shinR.rotation.set(THREE.MathUtils.lerp(-PI / 2 + 0.35, -Math.max(0, Math.sin(this.walkPhase)) * 0.7 * walk, st), 0, 0);

    // --- Spine and head ----------------------------------------------------------------------------------------
    const looking = w.state === 'looking';
    let hunch = boss ? (w.state === 'busy' ? -0.08 : 0.04) : w.state === 'busy' ? -0.22 : -0.06;
    hunch = THREE.MathUtils.lerp(hunch, 0.02, st);
    let headExtraPitch = 0;
    let bob = Math.sin(time * 1.8 + this.typingSeed) * 0.004;
    if (react?.kind === 'hit') {
      const k = react.t / react.dur;
      headExtraPitch = -Math.sin(Math.min(1, react.t / 0.18) * PI) * 0.45 * (1 - k);
      hunch -= Math.sin(Math.min(1, react.t / 0.2) * PI) * 0.15;
    }
    if (react?.kind === 'cue') {
      const k = react.t / react.dur;
      if (react.cue === 'cough') {
        const c = Math.max(0, Math.sin(react.t * 14)) * (k < 0.7 ? 1 : 0);
        hunch -= c * 0.12;
        headExtraPitch -= c * 0.15;
      } else if (react.cue === 'chairCreak') {
        hunch += Math.sin(Math.min(1, k * 1.4) * PI) * 0.35;
      } else if (react.cue === 'stretch') {
        hunch += Math.sin(k * PI) * 0.2;
      }
    }
    if (caught) {
      hunch += 0.08;
      bob += Math.abs(Math.sin(time * 9)) * 0.02;
    }
    const rel = wrapAngle(w.headYaw - this.yawSmooth);
    const twist = THREE.MathUtils.clamp(rel * 0.4, -0.75, 0.75);
    const headRel = THREE.MathUtils.clamp(rel - twist, -1.45, 1.45);
    b.spine.rotation.set(hunch, twist, 0);
    b.spine.position.y = 0.04 + bob;
    b.head.rotation.set(w.headPitch - hunch + headExtraPitch, headRel, 0);

    // --- Arms (IK targets in root space) -----------------------------------------------------------------------
    this.rig.mesh.updateMatrixWorld(true);
    const L = tmpL;
    const R = tmpR;
    const busy = w.state === 'busy' || w.state === 'warning';
    if (st > 0.5) {
      const a = Math.sin(this.walkPhase) * 0.18 * walk;
      L.set(-s.shoulderX - 0.04, standHip + 0.12, -a);
      R.set(s.shoulderX + 0.04, standHip + 0.12, a);
    } else if (boss) {
      if (busy) {
        L.set(-0.14, 0.86, -0.42);
        R.set(0.14, 0.86, -0.42);
      } else {
        // Arms crossed over the belly while scanning.
        L.set(0.08, 0.84, -0.36);
        R.set(-0.08, 0.88, -0.38);
      }
    } else {
      const deskZ = -0.58;
      if (busy || looking) {
        const ph = time * 11 + this.typingSeed;
        const tap = busy && w.state === 'busy' ? 1 : 0.2;
        L.set(0.0, 0.79 + Math.max(0, Math.sin(ph)) * 0.018 * tap, deskZ + 0.04);
        R.set(0.2, 0.79 + Math.max(0, Math.sin(ph * 1.13 + 1.7)) * 0.018 * tap, deskZ + 0.04);
      } else {
        L.set(-0.02, 0.8, deskZ + 0.06);
        R.set(0.22, 0.8, deskZ + 0.06);
      }
    }
    if (react?.kind === 'hit' && react.dur > 1 && react.t > 0.2) {
      // Rub the back of the head.
      const k = (react.t - 0.2) / (react.dur - 0.2);
      const rub = Math.sin(react.t * 16) * 0.03;
      R.set(0.05 + rub, s.hipY + s.torsoH + s.headLift + 0.06, s.hipZ + s.headR * 0.9 - (1 - Math.sin(k * PI)) * 0.15);
    }
    if (react?.kind === 'cue') {
      const k = react.t / react.dur;
      const up = s.hipY + s.torsoH + s.headLift + s.headR + 0.1;
      if (react.cue === 'stretch') {
        const e = Math.sin(Math.min(1, k * 1.3) * PI);
        L.lerp(tmpV.set(-0.14, up, 0.02), e);
        R.lerp(tmpV.set(0.14, up, 0.02), e);
      } else if (react.cue === 'chairCreak') {
        const e = Math.sin(Math.min(1, k * 1.4) * PI);
        L.lerp(tmpV.set(-0.12, s.hipY + s.torsoH + 0.14, s.hipZ + 0.12), e);
        R.lerp(tmpV.set(0.12, s.hipY + s.torsoH + 0.14, s.hipZ + 0.12), e);
      } else if (react.cue === 'cough') {
        R.lerp(tmpV.set(0.03, s.hipY + s.torsoH + 0.08, -0.26), Math.sin(Math.min(1, k * 1.2) * PI));
      } else if (react.cue === 'cupDown') {
        const mouth = tmpV.set(0.08, s.hipY + s.torsoH + 0.1, -0.28);
        const deskP = tmpV2.set(0.3, 0.8, -0.5);
        R.copy(k < 0.45 ? mouth : mouth.lerp(deskP, Math.min(1, (k - 0.45) / 0.35)));
      }
    }
    if (caught) {
      // Accusing point at the player.
      const reach = s.upper + s.fore;
      tmpV.set(0, 0, -1).applyAxisAngle(UP, headRel + twist);
      R.set(s.shoulderX * 0.6, s.hipY + s.torsoH + 0.05, 0).addScaledVector(tmpV, reach * 0.95);
      R.y += Math.sin(time * 10) * 0.02;
    }

    const toWorld = (v: THREE.Vector3) => v.applyMatrix4(root.matrixWorld);
    toWorld(L);
    toWorld(R);
    const pole = tmpPole;
    pole.set(-1, -0.6, 0.6).normalize().transformDirection(root.matrixWorld);
    solveTwoBone(b.armL, b.foreL, s.upper, s.fore + s.armR * 0.6, L, pole);
    pole.set(1, -0.6, 0.6).normalize().transformDirection(root.matrixWorld);
    solveTwoBone(b.armR, b.foreR, s.upper, s.fore + s.armR * 0.6, R, pole);
    this.rig.mesh.updateMatrixWorld(true);

    // Head world position for bubbles/FX.
    this.head.set(0, s.headLift, 0).applyMatrix4(b.head.matrixWorld);

    // Boss document between the hands while reading.
    if (this.doc) {
      const reading = boss && busy && st < 0.5 && !(react?.kind === 'cue' && react.cue === 'cupDown');
      this.doc.visible = reading && !gone;
      if (reading) {
        this.doc.position.copy(L).add(R).multiplyScalar(0.5);
        this.doc.position.y += 0.03;
        this.doc.rotation.set(0, this.yawSmooth, 0, 'YXZ');
        this.doc.rotateX(-0.9);
      }
    }

    this.updateFace(w, dt, caught);
    this.updateBubble(w, f, caught, gone);
    this.updateCone(w, f, gone);
  }

  private pointAt(t: number, out: THREE.Vector3): THREE.Vector3 {
    if (this.path.length < 2) return out.copy(this.path[0]);
    const total = this.pathLen[this.pathLen.length - 1];
    const d = t * total;
    for (let i = 1; i < this.path.length; i++) {
      if (d <= this.pathLen[i] || i === this.path.length - 1) {
        const seg = this.pathLen[i] - this.pathLen[i - 1];
        const k = seg > 0 ? THREE.MathUtils.clamp((d - this.pathLen[i - 1]) / seg, 0, 1) : 0;
        return out.copy(this.path[i - 1]).lerp(this.path[i], k);
      }
    }
    return out.copy(this.path[this.path.length - 1]);
  }

  private updateFace(w: WatcherState, dt: number, caught: boolean): void {
    let expr: FaceExpr;
    if (caught) expr = 'angry';
    else if (this.exprOverride) {
      expr = this.exprOverride.expr;
      this.exprOverride.left -= dt;
      if (this.exprOverride.left <= 0) this.exprOverride = null;
    } else if (w.mood !== 'normal') expr = w.mood;
    else if (w.state === 'busy') expr = this.def.kind === 'boss' ? 'reading' : 'focused';
    else if (w.state === 'looking') expr = w.seesPlayer ? 'suspicious' : 'normal';
    else expr = 'normal';

    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.blinkLeft = 0.12;
      this.blinkTimer = 2.2 + Math.random() * 3;
    }
    if (this.blinkLeft > 0) {
      this.blinkLeft -= dt;
      if (expr === 'normal' || expr === 'focused' || expr === 'suspicious' || expr === 'reading') expr = 'blink';
    }
    this.setExpr(expr);
  }

  private setExpr(expr: FaceExpr): void {
    if (this.expr === expr) return;
    this.expr = expr;
    const rect = faceCellRect(expr);
    for (let i = 0; i < this.faceCount; i++) {
      this.faceUv.setXY(this.faceStart + i, rect[0] + this.faceBase[i * 2] * rect[2], rect[1] + this.faceBase[i * 2 + 1] * rect[3]);
    }
    this.faceUv.needsUpdate = true;
  }

  private updateBubble(w: WatcherState, f: FrameInfo, caught: boolean, gone: boolean): void {
    let icon: BubbleIcon | null = null;
    let fill = 1;
    if (gone || w.state === 'away') icon = null;
    else if (caught || w.bubble === 'anger') icon = 'anger';
    else if (w.bubble === 'question') icon = 'question';
    else if (w.bubble === 'exclaim' || w.state === 'warning') {
      icon = 'exclaimEmpty';
      fill = w.state === 'warning' ? w.warning : 1;
    } else if (this.reaction?.kind === 'hit') icon = 'dizzy';
    else if (w.state === 'looking') icon = w.mood === 'suspicious' ? 'question' : 'eyes';
    else if (w.state === 'busy') icon = 'typing';

    // Keep the last icon while fading out; pop when a new icon appears.
    if (icon && icon !== this.bubbleIcon) {
      this.bubbleIcon = icon;
      this.bubblePop = 0;
    }
    const want = icon ? (icon === 'typing' ? 0.85 : 1) : 0;
    this.bubbleShow += (want - this.bubbleShow) * Math.min(1, f.dt * 10);
    if (!icon && this.bubbleShow < 0.02) this.bubbleIcon = null;
    this.bubblePop = Math.min(1, this.bubblePop + f.dt * 4);
    const cur = this.bubbleIcon;
    this.bubble.visible = cur !== null && this.bubbleShow > 0.01;
    if (!this.bubble.visible || !cur) return;
    const [cx, cy] = bubbleCell(cur);
    this.bubbleMat.uniforms.uCell.value.set(cx, cy);
    const [fx, fy] = cur === 'exclaimEmpty' ? bubbleCell('exclaimFull') : [cx, cy];
    this.bubbleMat.uniforms.uCell2.value.set(fx, fy);
    this.bubbleMat.uniforms.uFill.value = cur === 'exclaimEmpty' ? fill : 1;
    this.bubbleMat.uniforms.uOpacity.value = Math.min(1, this.bubbleShow);
    const dist = f.camera.position.distanceTo(this.head);
    const size = THREE.MathUtils.clamp(dist * 0.075, 0.26, 0.9) * (cur === 'typing' ? 0.8 : 1);
    const pop = 1 + Math.sin(this.bubblePop * PI) * 0.25 * (1 - this.bubblePop * 0.5);
    const shake = cur === 'exclaimEmpty' && fill > 0.6 ? Math.sin(f.time * 40) * 0.04 * size : 0;
    this.bubble.scale.setScalar(size * pop * (0.6 + 0.4 * this.bubbleShow));
    this.bubble.position.copy(this.head);
    this.bubble.position.y += this.spec.headR + size * 0.55 + Math.sin(f.time * 2.4) * 0.015;
    this.bubble.position.x += shake;
    this.bubble.quaternion.copy(f.camera.quaternion);
  }

  private updateCone(w: WatcherState, f: FrameInfo, gone: boolean): void {
    const want = w.state === 'looking' && !gone ? 1 : 0;
    this.coneShow += (want - this.coneShow) * Math.min(1, f.dt * 6);
    this.cone.visible = this.coneShow > 0.01;
    if (!this.cone.visible) return;
    const range = Math.min(this.def.view.range, 7.5);
    this.cone.position.set(this.head.x, 0.015, this.head.z);
    this.cone.rotation.y = w.headYaw;
    this.cone.scale.setScalar(range * (0.4 + 0.6 * this.coneShow));
    const u = this.coneMat.uniforms;
    u.uOpacity.value = this.coneShow * (w.seesPlayer ? 0.85 : 0.6);
    (u.uColor.value as THREE.Color).set(w.seesPlayer ? '#ff4d4d' : '#ffcf3a');
    u.uTime.value = f.time;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const tmpPos = new THREE.Vector3();
const tmpAhead = new THREE.Vector3();
const tmpL = new THREE.Vector3();
const tmpR = new THREE.Vector3();
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpPole = new THREE.Vector3();

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + wrapAngle(b - a) * t;
}

export function createCharacters(scene: THREE.Scene, level: LevelDef): Characters {
  const disposer = new Disposer();
  const bubbleTex = disposer.track(bubbleAtlas());
  const materials = new Map<WatcherKind, THREE.MeshStandardMaterial>();
  const materialFor = (kind: WatcherKind) => {
    let m = materials.get(kind);
    if (!m) {
      const tex = disposer.track(faceAtlas(kind === 'boss' ? 'boss' : 'coworker', P.skin));
      m = disposer.track(new THREE.MeshStandardMaterial({ vertexColors: true, map: tex, roughness: 0.62 }));
      materials.set(kind, m);
    }
    return m;
  };
  const watchers = level.watchers.filter((d) => d.kind !== 'camera').map((d) => new Watcher(d, scene, materialFor(d.kind), bubbleTex, disposer));
  const byId = new Map(watchers.map((w) => [w.def.id, w]));

  return {
    update(states, frame) {
      for (const s of states) byId.get(s.id)?.update(s, frame);
    },
    onEvent(e) {
      for (const w of watchers) w.onEvent(e);
    },
    headPosition(id, out) {
      const w = byId.get(id);
      return w ? w.headPosition(out) : null;
    },
    reset() {
      for (const w of watchers) w.reset();
    },
    dispose() {
      disposer.dispose();
    },
  };
}
