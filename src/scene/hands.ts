import * as THREE from 'three';
import type { GameEvent, LevelDef, SessionState } from '../game/types';
import { capsule, cylinder, Disposer, MeshBuilder, sphere, xf } from './builder';
import type { Materials } from './materials';
import { PALETTE as P } from './palette';
import { RigBuilder, type Rig } from './rig';
import { FACE_ATLAS } from './textures';

/**
 * First-person cartoon hands in world space at the player's desk (one rigid-skinned mesh for both arms).
 * working: typing with finger taps. aiming: right hand raised holding a paper ball at the throw origin.
 * throwing: flick follow-through on the `throw` event, then the hand crumples a new sheet while reloading.
 * holding (eat): left hand loops bag -> mouth -> munch while the right hand keeps "working".
 */
export interface Hands {
  update(state: Readonly<SessionState>, dt: number, time: number, bagMouth: THREE.Vector3 | null): void;
  onEvent(e: GameEvent): void;
  /** World position of the mouth area, for crumbs. Set when a munch happens this frame. */
  readonly munched: THREE.Vector3 | null;
  reset(): void;
  dispose(): void;
}

const PI = Math.PI;
const FINGERS = 4;

interface ArmPose {
  wrist: THREE.Vector3;
  quat: THREE.Quaternion;
  curl: number[];
  thumb: number;
}

function pose(): ArmPose {
  return { wrist: new THREE.Vector3(), quat: new THREE.Quaternion(), curl: [0, 0, 0, 0], thumb: 0 };
}

const euler = new THREE.Euler(0, 0, 0, 'YXZ');
function setQuat(q: THREE.Quaternion, yaw: number, pitch: number, roll: number): THREE.Quaternion {
  return q.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ'));
}

function smoothstep(a: number, b: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Local offset of a held ball from the right wrist (in front of the palm). */
const BALL_IN_HAND = new THREE.Vector3(0.0, -0.045, -0.06);

export function createHands(scene: THREE.Scene, level: LevelDef, mats: Materials, ballGeometry: THREE.BufferGeometry): Hands {
  const disposer = new Disposer();
  const specs: { name: string; parent: string | null; pos: [number, number, number] }[] = [{ name: 'root', parent: null, pos: [0, 0, 0] }];
  // [x for a right hand, finger length]; index (0) sits next to the thumb on the -X side of a right hand.
  const knuckles: [number, number][] = [
    [-0.03, 0.05],
    [-0.01, 0.055],
    [0.01, 0.052],
    [0.029, 0.042],
  ];
  for (const S of ['L', 'R'] as const) {
    const s = S === 'L' ? -1 : 1;
    specs.push({ name: `fa${S}`, parent: 'root', pos: [0, 0, 0] });
    specs.push({ name: `hand${S}`, parent: `fa${S}`, pos: [0, 0, 0] });
    knuckles.forEach(([x], i) => specs.push({ name: `f${S}${i}`, parent: `hand${S}`, pos: [s * x, 0.002, -0.078 + Math.abs(i - 1.5) * 0.004] }));
    specs.push({ name: `th${S}`, parent: `hand${S}`, pos: [-s * 0.038, -0.006, -0.028] });
  }
  const rig = new RigBuilder(specs, FACE_ATLAS.whiteUv);
  for (const S of ['L', 'R'] as const) {
    const s = S === 'L' ? -1 : 1;
    const fa = rig.on(`fa${S}`);
    fa.add(capsule(0.046, 0.4, 4, 14), P.sleeve, xf(0, 0, 0.25, PI / 2, 0, 0));
    fa.add(cylinder(0.05, 0.05, 0.045, 16), P.cuff, xf(0, 0, 0.055, PI / 2, 0, 0));
    fa.add(cylinder(0.051, 0.051, 0.006, 16), P.sleeveDark, xf(0, 0, 0.08, PI / 2, 0, 0));
    fa.sphere(0.007, '#ffffff', xf(s * -0.02, 0.046, 0.06));
    if (S === 'L') {
      fa.box(0.03, 0.012, 0.034, P.watch, xf(0, 0.038, 0.01), 0.005);
      fa.box(0.022, 0.004, 0.024, '#9fd3ff', xf(0, 0.045, 0.01), 0.003);
      fa.add(cylinder(0.04, 0.04, 0.016, 14), P.watch, xf(0, 0, 0.012, PI / 2, 0, 0));
    }
    const hand = rig.on(`hand${S}`);
    hand.sphere(0.032, P.skin, xf(0, -0.002, 0.0));
    hand.box(0.078, 0.032, 0.08, P.skin, xf(0, 0, -0.038), 0.016);
    hand.sphere(0.026, P.skin, xf(-s * 0.022, -0.008, -0.028, 0, 0, 0, 1, 0.7, 1.3));
    for (let i = 0; i < FINGERS; i++) {
      const len = knuckles[i][1];
      const f = rig.on(`f${S}${i}`);
      f.add(capsule(0.0142, len - 0.028, 3, 8), P.skin, xf(0, 0, -len / 2 + 0.006, PI / 2, 0, 0));
      f.add(sphere(1, 8, 6), '#fbe0cc', xf(0, 0.009, -len + 0.016, 0, 0, 0, 0.009, 0.004, 0.01));
    }
    rig.on(`th${S}`).add(capsule(0.0158, 0.025, 3, 8), P.skin, xf(0, 0, -0.024, PI / 2, 0, 0));
  }
  const material = disposer.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
  const built: Rig = rig.build(material);
  disposer.track(built.mesh.geometry);
  built.mesh.castShadow = true;
  built.mesh.receiveShadow = true;
  disposer.attach(scene, built.mesh);
  const b = built.bones;

  const ball = new THREE.Mesh(ballGeometry, mats.paper);
  ball.castShadow = true;
  b.handR.add(ball);
  ball.position.copy(BALL_IN_HAND);
  const sugar = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.034, 0.034), mats.sugar);
  sugar.castShadow = true;
  b.handR.add(sugar);
  sugar.position.copy(BALL_IN_HAND);
  sugar.visible = false;
  disposer.track(sugar.geometry);
  const chipB = new MeshBuilder();
  chipB.add(sphere(1, 12, 6), P.chip, xf(0, 0, 0, 0.3, 0, 0, 0.03, 0.006, 0.024));
  chipB.add(sphere(1, 8, 4), '#e9a93a', xf(0.006, 0.003, 0.003, 0.3, 0, 0, 0.006, 0.002, 0.005));
  const chip = chipB.build(mats.solid);
  disposer.track(chip.geometry);
  chip.castShadow = true;
  b.handL.add(chip);
  chip.position.set(0.0, -0.02, -0.12);
  chip.visible = false;

  const keyboard = level.decor.find((d) => d.prop === 'keyboard' && d.id.startsWith('my')) ?? level.decor.find((d) => d.prop === 'keyboard');
  const kb = keyboard ? new THREE.Vector3(keyboard.base.x, keyboard.base.y, keyboard.base.z) : new THREE.Vector3(0, 0.9, -0.62);
  const resting = !keyboard;
  const throwOrigin = new THREE.Vector3(level.player.throwOrigin.x, level.player.throwOrigin.y, level.player.throwOrigin.z);
  const mouth = new THREE.Vector3(level.player.eye.x - 0.02, level.player.eye.y - 0.15, level.player.eye.z - 0.24);

  const cur = { L: pose(), R: pose() };
  const tgt = { L: pose(), R: pose() };
  const taps = { L: [0, 0, 0, 0], R: [0, 0, 0, 0] };
  const tapTimer = { L: 0.1, R: 0.17 };
  let initialized = false;
  let throwT = -1;
  let eatT = 0;
  let wasHolding = false;
  let aimT = 0;
  let munched: THREE.Vector3 | null = null;
  const munchPos = new THREE.Vector3();
  let lastMunchCycle = -1;

  const tmpQ = new THREE.Quaternion();
  const tmpV = new THREE.Vector3();
  const tmpM = new THREE.Matrix4();
  const elbowPos = new THREE.Vector3();
  const xAxis = new THREE.Vector3();
  const yAxis = new THREE.Vector3();
  const zAxis = new THREE.Vector3();

  function restPose(S: 'L' | 'R', time: number, out: ArmPose): void {
    const s = S === 'L' ? -1 : 1;
    const bob = Math.sin(time * 1.6 + s) * 0.004;
    out.wrist.set(kb.x + s * 0.16, kb.y + 0.03 + bob, kb.z + 0.16);
    setQuat(out.quat, s * 0.15, -0.55, s * 0.08);
    for (let i = 0; i < FINGERS; i++) out.curl[i] = -0.22;
    out.thumb = 0.15;
  }

  function typingPose(S: 'L' | 'R', time: number, out: ArmPose, intensity: number): void {
    const s = S === 'L' ? -1 : 1;
    const x = kb.x + s * 0.115 + (S === 'R' ? 0.01 : 0);
    const drift = Math.sin(time * 1.7 + s) * 0.008;
    const bob = Math.abs(Math.sin(time * 9.5 + (S === 'L' ? 0 : 1.3))) * 0.006 * intensity;
    out.wrist.set(x + drift, kb.y + 0.052 + bob, kb.z + 0.105);
    setQuat(out.quat, s * 0.22 + Math.sin(time * 2.1 + s) * 0.03, -0.18, s * 0.12);
    for (let i = 0; i < FINGERS; i++) out.curl[i] = -0.38 + taps[S][i] * -0.6 * intensity;
    out.thumb = 0.2;
  }

  function aimPose(time: number, out: ArmPose, reload: number): void {
    const hold = smoothstep(0, 0.35, aimT);
    setQuat(out.quat, 0.25, 0.35 + hold * 0.15, -1.05);
    // Place the wrist so the ball sits exactly at the throw origin (pulled back a touch while winding up).
    tmpV.copy(BALL_IN_HAND).applyQuaternion(out.quat);
    out.wrist.copy(throwOrigin).sub(tmpV);
    out.wrist.z += hold * 0.03;
    out.wrist.y -= hold * 0.015 - Math.sin(time * 3) * 0.003;
    const grip = 0.6 + 0.6 * Math.max(0.3, reload);
    for (let i = 0; i < FINGERS; i++) out.curl[i] = -grip - i * 0.06;
    out.thumb = -0.5;
  }

  function followThrough(t: number, out: ArmPose): void {
    // 0..0.09: flick forward and up, fingers open. 0.09..0.5: settle down to the side.
    const a = smoothstep(0, 0.09, t);
    const c = smoothstep(0.09, 0.5, t);
    out.wrist.set(
      THREE.MathUtils.lerp(throwOrigin.x + 0.03, 0.2, c),
      THREE.MathUtils.lerp(throwOrigin.y + 0.12 * a, 0.84, c),
      THREE.MathUtils.lerp(throwOrigin.z - 0.13 * a + 0.06, -0.5, c),
    );
    setQuat(out.quat, 0.2, THREE.MathUtils.lerp(0.4, -0.5, a) * (1 - c) - c * 0.2, THREE.MathUtils.lerp(-1.0, -0.4, a) * (1 - c) - c * 0.5);
    for (let i = 0; i < FINGERS; i++) out.curl[i] = THREE.MathUtils.lerp(-0.9, -0.08, a) * (1 - c) + c * -0.5;
    out.thumb = 0.1;
  }

  function reloadPose(time: number, out: ArmPose, reload: number): void {
    out.wrist.set(0.2, 0.83, -0.5);
    setQuat(out.quat, 0.3, -0.05, -0.9);
    const squeeze = Math.sin(time * 18) * 0.25 * (1 - reload);
    for (let i = 0; i < FINGERS; i++) out.curl[i] = -0.9 + squeeze;
    out.thumb = -0.4;
  }

  function eatPose(t: number, out: ArmPose, bag: THREE.Vector3 | null, period: number): number {
    const p = (t % period) / period;
    const into = bag ?? tmpV.set(-0.14, 0.88, -0.9);
    const dip = Math.sin(Math.min(1, p / 0.3) * PI) * 0.035;
    const reach = new THREE.Vector3(into.x + 0.01, into.y + 0.02 - dip, into.z + 0.06);
    const lift = smoothstep(0.28, 0.55, p) * (1 - smoothstep(0.78, 1.0, p));
    out.wrist.copy(reach).lerp(mouth, lift);
    out.wrist.x += Math.sin(t * 30) * 0.004 * (p > 0.55 && p < 0.78 ? 1 : 0);
    setQuat(out.quat, -0.35 + lift * 0.2, THREE.MathUtils.lerp(-0.85, 1.2, lift), THREE.MathUtils.lerp(0.4, 0.2, lift));
    for (let i = 0; i < FINGERS; i++) out.curl[i] = THREE.MathUtils.lerp(-0.3, -0.85, smoothstep(0.2, 0.32, p)) - i * 0.05;
    out.thumb = -0.6;
    return p;
  }

  function apply(S: 'L' | 'R'): void {
    const s = S === 'L' ? -1 : 1;
    const p = cur[S];
    const fa = b[`fa${S}`];
    const hand = b[`hand${S}`];
    // Forearm runs from the wrist back toward an elbow anchor below the camera.
    elbowPos.set(s * 0.25, 0.78, -0.02);
    elbowPos.y += Math.max(0, p.wrist.y - 0.85) * 0.6;
    zAxis.copy(elbowPos).sub(p.wrist).normalize();
    xAxis.set(0, 1, 0).cross(zAxis).normalize();
    yAxis.copy(zAxis).cross(xAxis);
    tmpM.makeBasis(xAxis, yAxis, zAxis);
    fa.quaternion.setFromRotationMatrix(tmpM);
    fa.position.copy(p.wrist);
    hand.quaternion.copy(tmpQ.copy(fa.quaternion).invert().multiply(p.quat));
    for (let i = 0; i < FINGERS; i++) b[`f${S}${i}`].rotation.set(p.curl[i], 0, 0);
    b[`th${S}`].rotation.set(p.thumb * 0.6, s * 0.35, -s * 0.3);
  }

  function blend(S: 'L' | 'R', k: number): void {
    const c = cur[S];
    const t = tgt[S];
    c.wrist.lerp(t.wrist, k);
    c.quat.slerp(t.quat, k);
    for (let i = 0; i < FINGERS; i++) c.curl[i] += (t.curl[i] - c.curl[i]) * k;
    c.thumb += (t.thumb - c.thumb) * k;
  }

  function updateTaps(S: 'L' | 'R', dt: number): void {
    tapTimer[S] -= dt;
    for (let i = 0; i < FINGERS; i++) taps[S][i] = Math.max(0, taps[S][i] - dt * 9);
    if (tapTimer[S] <= 0) {
      taps[S][Math.floor(Math.random() * FINGERS)] = 1;
      tapTimer[S] = 0.06 + Math.random() * 0.12;
    }
  }

  return {
    get munched() {
      return munched;
    },
    onEvent(e) {
      if (e.type === 'throw') throwT = 0;
    },
    update(state, dt, time, bagMouth) {
      munched = null;
      updateTaps('L', dt);
      updateTaps('R', dt);
      const playing = state.phase === 'playing';
      const pose = state.pose;
      aimT = pose === 'aiming' ? aimT + dt : 0;
      if (throwT >= 0) throwT += dt;
      if (throwT > 0.5) throwT = -1;

      // Right hand.
      let kR = 14;
      if (throwT >= 0) {
        followThrough(throwT, tgt.R);
        kR = 40;
      } else if (pose === 'aiming') {
        aimPose(time, tgt.R, state.heldItem ? 1 : state.reload);
        kR = 18;
      } else if (pose === 'throwing' && state.reload < 1) {
        reloadPose(time, tgt.R, state.reload);
      } else if (resting) {
        restPose('R', time, tgt.R);
      } else {
        typingPose('R', time, tgt.R, playing ? 1 : 0.3);
      }
      const showBall = (pose === 'aiming' || (pose === 'throwing' && throwT < 0)) && state.heldItem !== null ? 1 : pose === 'aiming' || (pose === 'throwing' && throwT < 0) ? state.reload : 0;
      const holdingSugar = (state.heldItem ?? level.items.kinds[0]) === 'sugar';
      ball.visible = !holdingSugar && showBall > 0.05 && throwT < 0;
      sugar.visible = holdingSugar && showBall > 0.05 && throwT < 0;
      ball.scale.setScalar(0.045 * (0.35 + 0.65 * showBall));
      sugar.scale.setScalar(0.35 + 0.65 * showBall);
      ball.rotation.set(time * 0.6, time * 0.4, 0);
      sugar.rotation.set(time * 0.8, time * 0.5, 0.2);

      // Left hand.
      const holding = pose === 'holding' && state.hold !== null;
      if (holding && !wasHolding) eatT = 0;
      wasHolding = holding;
      let kL = 14;
      chip.visible = false;
      if (holding) {
        const spot = level.holdSpots.find((s) => s.id === state.hold?.spotId);
        const period = Math.max(0.45, spot?.noiseInterval ?? 0.7);
        eatT += dt;
        const p = eatPose(eatT, tgt.L, bagMouth, period);
        chip.visible = p > 0.3 && p < 0.66;
        kL = 20;
        const cycle = Math.floor(eatT / period);
        if (p > 0.6 && cycle !== lastMunchCycle) {
          lastMunchCycle = cycle;
          munched = munchPos.copy(mouth).add(tmpV.set(0, -0.03, -0.04));
        }
      } else if (resting) {
        restPose('L', time, tgt.L);
      } else {
        typingPose('L', time, tgt.L, playing ? 1 : 0.3);
      }

      if (!initialized) {
        for (const S of ['L', 'R'] as const) {
          cur[S].wrist.copy(tgt[S].wrist);
          cur[S].quat.copy(tgt[S].quat);
          cur[S].curl = [...tgt[S].curl];
          cur[S].thumb = tgt[S].thumb;
        }
        initialized = true;
      }
      blend('L', 1 - Math.exp(-kL * dt));
      blend('R', 1 - Math.exp(-kR * dt));
      apply('L');
      apply('R');
    },
    reset() {
      throwT = -1;
      eatT = 0;
      aimT = 0;
      initialized = false;
    },
    dispose() {
      disposer.dispose();
    },
  };
}
