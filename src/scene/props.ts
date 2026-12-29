import * as THREE from 'three';
import type { BinDef, FanDef, GameEvent, HoldSpotDef, LevelDef, SessionState, TargetDef } from '../game/types';
import { capsule, Disposer, lathe, MeshBuilder, torus, xf } from './builder';
import type { Materials } from './materials';
import { PALETTE as P } from './palette';

/**
 * Animated props: oscillating fans, bins (squash on score, wobble on rim hits), the chips bag (rustles and
 * deflates while eaten), the wall clock and the coworker's cup target.
 */
export interface Props {
  update(state: Readonly<SessionState>, dt: number, time: number): void;
  onEvent(e: GameEvent): void;
  /** Top of a hold-spot prop in world space (where the hand reaches in). */
  holdSpotMouth(spotId: string, out: THREE.Vector3): THREE.Vector3 | null;
  reset(): void;
  dispose(): void;
}

const PI = Math.PI;

interface FanRig {
  def: FanDef;
  head: THREE.Group;
  blades: THREE.Object3D;
  ribbon: THREE.Object3D;
  spin: number;
}

interface BinRig {
  def: BinDef;
  group: THREE.Group;
  /** Squash-and-stretch spring. */
  squash: number;
  squashVel: number;
  wobble: number;
  wobbleAxis: THREE.Vector3;
}

interface ChipsRig {
  spot: HoldSpotDef;
  group: THREE.Group;
  bag: THREE.Mesh;
  rustle: number;
  shown: number;
}

interface CupRig {
  target: TargetDef;
  group: THREE.Group;
  wobble: number;
  wobbleVel: number;
  axis: THREE.Vector3;
}

export function createProps(scene: THREE.Scene, level: LevelDef, mats: Materials): Props {
  const disposer = new Disposer();
  const meshOf = (b: MeshBuilder, mat: THREE.Material, cast = true): THREE.Mesh => {
    const m = b.build(mat);
    disposer.track(m.geometry);
    m.castShadow = cast;
    m.receiveShadow = true;
    return m;
  };

  // --- Fans ---------------------------------------------------------------------------------------------------
  const fans: FanRig[] = level.fans.map((def) => {
    const stand = new MeshBuilder();
    stand.cyl(0.17, 0.19, 0.045, P.fanBody, xf(0, 0.022, 0), 24);
    stand.cyl(0.12, 0.15, 0.02, P.fanAccent, xf(0, 0.055, 0), 24);
    stand.cyl(0.02, 0.02, def.head.y - 0.16, P.fanCage, xf(0, (def.head.y - 0.16) / 2 + 0.05, 0), 10);
    stand.cyl(0.03, 0.03, 0.06, P.fanBody, xf(0, def.head.y - 0.42, 0), 12);
    stand.box(0.05, 0.03, 0.03, P.fanAccent, xf(0, def.head.y - 0.3, -0.03), 0.01);
    const standMesh = meshOf(stand, mats.glossy);
    standMesh.position.set(def.head.x, 0, def.head.z);
    disposer.attach(scene, standMesh);

    const head = new THREE.Group();
    head.position.set(def.head.x, def.head.y, def.head.z);
    const body = new MeshBuilder();
    body.add(capsule(0.065, 0.1, 4, 14), P.fanBody, xf(0, 0, 0.13, PI / 2, 0, 0));
    body.cyl(0.03, 0.035, 0.12, P.fanBody, xf(0, -0.1, 0.11), 10);
    body.sphere(0.03, P.fanAccent, xf(0, 0.07, 0.16));
    // Cage: front and back rings with spokes, center badge.
    body.add(torus(0.2, 0.008, 6, 40), P.fanCage, xf(0, 0, -0.06));
    body.add(torus(0.2, 0.008, 6, 40), P.fanCage, xf(0, 0, 0.04));
    body.add(torus(0.21, 0.012, 6, 40), P.fanAccent, xf(0, 0, -0.01, 0, 0, 0, 1, 1, 1));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * PI * 2;
      body.box(0.004, 0.2, 0.004, P.fanCage, xf(Math.cos(a) * 0.1, Math.sin(a) * 0.1, -0.065, 0, 0, a - PI / 2));
      body.box(0.004, 0.004, 0.1, P.fanCage, xf(Math.cos(a) * 0.2, Math.sin(a) * 0.2, -0.01));
    }
    body.cyl(0.045, 0.045, 0.015, P.fanAccent, xf(0, 0, -0.068, PI / 2, 0, 0), 18);
    const bodyMesh = meshOf(body, mats.glossy);
    head.add(bodyMesh);

    const bladeB = new MeshBuilder();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * PI * 2;
      bladeB.add(new THREE.SphereGeometry(1, 12, 6), '#bfe6dc', xf(Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0, 0.25, 0, a, 0.085, 0.045, 0.008));
    }
    bladeB.cyl(0.03, 0.03, 0.04, P.fanBody, xf(0, 0, 0, PI / 2, 0, 0), 12);
    const blades = meshOf(bladeB, mats.glossy, false);
    blades.position.z = -0.015;
    head.add(blades);

    // A little ribbon tied to the cage that flutters with the airflow.
    const ribbonB = new MeshBuilder();
    ribbonB.box(0.025, 0.006, 0.16, '#ff6f91', xf(0, 0, -0.08), 0.002);
    const ribbon = meshOf(ribbonB, mats.solid, false);
    ribbon.position.set(0, 0.2, -0.06);
    head.add(ribbon);
    disposer.attach(scene, head);
    return { def, head, blades, ribbon, spin: 0 };
  });

  // --- Bins ---------------------------------------------------------------------------------------------------
  const bins: BinRig[] = level.bins.map((def) => {
    const b = new MeshBuilder();
    const r = def.radius;
    const h = def.height;
    if (def.style === 'cup') {
      const mug = def.id === 'bossCup' ? P.mugWhite : P.mugYellow;
      b.add(lathe([[0, 0], [r * 0.82, 0], [r * 0.9, h * 0.08], [r, h], [r * 0.86, h], [r * 0.78, h * 0.12], [0, h * 0.12]], 20), mug);
      b.cyl(r * 0.76, r * 0.76, 0.006, P.coffee, xf(0, h * 0.78, 0), 16);
      b.add(torus(h * 0.28, r * 0.16, 6, 12, PI * 1.15), mug, xf(-r * 1.05, h * 0.5, 0, 0, 0, PI * 0.42));
      if (def.id === 'bossCup') b.box(r * 1.05, h * 0.32, 0.004, '#e2423f', xf(0, h * 0.48, r * 0.98), 0.003);
    } else {
      const rb = r * 0.8;
      const wall = 0.012;
      b.add(lathe([[0, 0], [rb, 0], [rb + 0.004, 0.01], [r, h]], 28), P.bin);
      b.add(lathe([[r - wall, h], [rb - wall, 0.03], [0, 0.03]], 28), P.binInner);
      b.add(torus(r - wall / 2, def.rimThickness + 0.004, 8, 36), P.binRim, xf(0, h, 0, PI / 2, 0, 0));
      b.add(torus(rb + (r - rb) * 0.15, 0.006, 6, 30), P.binRim, xf(0, h * 0.12, 0, PI / 2, 0, 0));
      // Recycling sticker facing the player.
      b.box(0.07, 0.07, 0.004, P.binRim, xf(0, h * 0.55, r * 0.92, -0.08, 0, PI / 4), 0.01);
      b.box(0.04, 0.04, 0.006, '#7fcf9a', xf(0, h * 0.55, r * 0.93, -0.08, 0, PI / 4), 0.008);
    }
    const mesh = meshOf(b, mats.glossy);
    const group = new THREE.Group();
    group.position.set(def.base.x, def.base.y, def.base.z);
    group.add(mesh);
    disposer.attach(scene, group);
    return { def, group, squash: 0, squashVel: 0, wobble: 0, wobbleAxis: new THREE.Vector3(1, 0, 0) };
  });

  // --- Chips bag ----------------------------------------------------------------------------------------------
  const chips: ChipsRig[] = level.holdSpots
    .filter((s) => s.prop === 'chipsBag')
    .map((spot) => {
      const group = new THREE.Group();
      group.position.set(spot.position.x, spot.position.y - 0.065, spot.position.z);
      group.rotation.set(0, 0.18, 0);
      const bag =
        spot.id === 'pudding'
          ? meshOf(puddingGeometry(), mats.glossy)
          : new THREE.Mesh(disposer.track(chipsBagGeometry(mats)), mats.decal);
      bag.castShadow = true;
      bag.receiveShadow = true;
      group.add(bag);
      disposer.attach(scene, group);
      return { spot, group, bag, rustle: 0, shown: 0 };
    });

  // --- Wall clock ---------------------------------------------------------------------------------------------
  const clockDef = level.decor.find((d) => d.prop === 'wallClock');
  let hourHand: THREE.Object3D | null = null;
  let minuteHand: THREE.Object3D | null = null;
  if (clockDef) {
    const r = (clockDef.size?.x ?? 0.36) / 2;
    const group = new THREE.Group();
    group.position.set(clockDef.base.x, clockDef.base.y, clockDef.base.z);
    group.rotation.y = clockDef.yaw;
    const frame = new MeshBuilder();
    frame.add(torus(r, 0.022, 10, 40), P.clockRim);
    frame.cyl(r, r, 0.03, P.clockRim, xf(0, 0, 0.02, PI / 2, 0, 0), 32);
    frame.cyl(0.012, 0.012, 0.012, P.clockHand, xf(0, 0, -0.025, PI / 2, 0, 0), 12);
    group.add(meshOf(frame, mats.glossy, false));
    const face = new MeshBuilder({ uv: true });
    face.add(new THREE.CircleGeometry(r - 0.008, 40), '#ffffff', xf(0, 0, -0.006, 0, PI, 0), { uvRect: mats.decals.rect('clockFace') });
    group.add(meshOf(face, mats.decal, false));
    const hand = (len: number, width: number, color: string, z: number) => {
      const b = new MeshBuilder();
      b.box(width, len, 0.006, color, xf(0, len / 2 - 0.015, 0), 0.002);
      const m = meshOf(b, mats.solid, false);
      m.position.z = z;
      group.add(m);
      return m;
    };
    hourHand = hand(r * 0.55, 0.016, P.clockHand, -0.012);
    minuteHand = hand(r * 0.8, 0.01, P.clockHand, -0.017);
    disposer.attach(scene, group);
  }

  // --- Cup target ---------------------------------------------------------------------------------------------
  const cups: CupRig[] = level.targets
    .filter((t) => t.kind === 'cup')
    .map((target) => {
      const b = new MeshBuilder();
      const r = target.radius * 0.9;
      const h = target.radius * 2;
      b.add(lathe([[0, 0], [r * 0.92, 0], [r, h * 0.08], [r, h], [r * 0.86, h], [r * 0.86, h * 0.15], [0, h * 0.15]], 18), P.mugYellow);
      b.cyl(r * 0.86, r * 0.86, 0.004, P.coffee, xf(0, h * 0.8, 0), 16);
      b.add(torus(h * 0.28, r * 0.17, 6, 12, PI * 1.2), P.mugYellow, xf(-r * 1.02, h * 0.52, 0, 0, 0, PI * 0.4));
      b.box(r * 1.1, h * 0.35, 0.004, '#e2423f', xf(0, h * 0.5, r * 1.0), 0.003);
      const group = new THREE.Group();
      group.position.set(target.center.x, target.center.y - target.radius - 0.01, target.center.z);
      group.add(meshOf(b, mats.glossy));
      disposer.attach(scene, group);
      return { target, group, wobble: 0, wobbleVel: 0, axis: new THREE.Vector3(1, 0, 0) };
    });

  const tmpV = new THREE.Vector3();

  function onEvent(e: GameEvent): void {
    switch (e.type) {
      case 'binScore': {
        const bin = bins.find((b) => b.def.id === e.binId);
        if (bin) bin.squashVel -= e.rimTouches === 0 ? 3.2 : 2.4;
        break;
      }
      case 'binRim': {
        const bin = bins.find((b) => b.def.id === e.binId);
        if (bin) {
          bin.wobble = Math.min(0.2, bin.wobble + 0.05 + e.impactSpeed * 0.02);
          tmpV.set(e.pos.x - bin.def.base.x, 0, e.pos.z - bin.def.base.z).normalize();
          bin.wobbleAxis.set(tmpV.z, 0, -tmpV.x);
        }
        break;
      }
      case 'targetHit': {
        const cup = cups.find((c) => c.target.id === e.targetId);
        if (cup) {
          cup.wobbleVel += 4 + e.impactSpeed * 0.6;
          tmpV.set(e.pos.x - cup.target.center.x, 0, e.pos.z - cup.target.center.z);
          if (tmpV.lengthSq() < 1e-6) tmpV.set(0, 0, 1);
          tmpV.normalize();
          cup.axis.set(-tmpV.z, 0, tmpV.x);
        }
        break;
      }
      case 'projectileBounce': {
        if (e.colliderId === null) break;
        const cup = cups.find((c) => c.target.id === e.colliderId);
        if (cup) cup.wobbleVel += 1.5;
        break;
      }
      default:
        break;
    }
  }

  function update(state: Readonly<SessionState>, dt: number, time: number): void {
    state.fans.forEach((f, i) => {
      const rig = fans[i];
      if (!rig) return;
      rig.head.rotation.set(0.06, f.yaw, 0, 'YXZ');
      const target = f.on ? 26 : 0;
      rig.spin += dt * target;
      rig.blades.rotation.z = rig.spin;
      rig.ribbon.rotation.set(-0.35 + Math.sin(time * 17 + i) * 0.25 * (f.on ? 1 : 0.1), Math.sin(time * 11) * 0.2, 0);
    });

    for (const bin of bins) {
      // Damped spring: squash goes negative (flatten) then rebounds.
      const k = 160;
      const c = 9;
      bin.squashVel += (-k * bin.squash - c * bin.squashVel) * dt;
      bin.squash += bin.squashVel * dt;
      const s = bin.squash;
      bin.group.scale.set(1 - s * 0.6, 1 + s, 1 - s * 0.6);
      bin.wobble *= Math.exp(-dt * 3);
      const w = bin.wobble * Math.sin(time * 26);
      bin.group.quaternion.setFromAxisAngle(bin.wobbleAxis, w);
    }

    for (const cup of cups) {
      const k = 120;
      const c = 6;
      cup.wobbleVel += (-k * cup.wobble - c * cup.wobbleVel) * dt;
      cup.wobble += cup.wobbleVel * dt;
      cup.group.quaternion.setFromAxisAngle(cup.axis, THREE.MathUtils.clamp(cup.wobble, -0.6, 0.6) * 0.5);
    }

    for (const rig of chips) {
      const progress = state.holdProgress[rig.spot.id] ?? 0;
      const holding = state.hold?.spotId === rig.spot.id;
      rig.rustle += ((holding ? 1 : 0) - rig.rustle) * Math.min(1, dt * 10);
      const empty = progress >= 1;
      rig.shown += ((empty ? 1 : 0) - rig.shown) * Math.min(1, dt * 6);
      // Deflates as it is eaten; when done it lies crumpled and flat.
      const fill = 1 - progress * 0.35;
      const crunch = holding ? Math.abs(Math.sin(time * PI / Math.max(0.2, rig.spot.noiseInterval))) : 0;
      const e = rig.shown;
      rig.bag.scale.set(1 + 0.04 * crunch * rig.rustle - e * 0.1, fill * (1 - e * 0.55), fill * (1 - e * 0.4));
      rig.bag.rotation.set(-0.12 - e * 1.2 + Math.sin(time * 23) * 0.06 * rig.rustle, Math.sin(time * 19) * 0.08 * rig.rustle, Math.sin(time * 29) * 0.05 * rig.rustle + e * 0.4);
      rig.bag.position.y = 0.005 * crunch * rig.rustle;
    }

    if (hourHand && minuteHand) {
      const min = state.clockMin;
      // The clock group is yawed so local -Z faces the room; seen from there, +Z rotation runs clockwise.
      minuteHand.rotation.z = ((min % 60) / 60) * PI * 2;
      hourHand.rotation.z = (((min / 60) % 12) / 12) * PI * 2;
    }
  }

  return {
    update,
    onEvent,
    holdSpotMouth(spotId, out) {
      const rig = chips.find((c) => c.spot.id === spotId);
      if (!rig) return null;
      return out.set(0, 0.15, 0.0).applyMatrix4(rig.group.matrixWorld);
    },
    reset() {
      for (const bin of bins) {
        bin.squash = bin.squashVel = bin.wobble = 0;
      }
      for (const cup of cups) cup.wobble = cup.wobbleVel = 0;
    },
    dispose() {
      disposer.dispose();
    },
  };
}

/** Caramel pudding in a glass cup, standing on its base. */
function puddingGeometry(): MeshBuilder {
  const b = new MeshBuilder();
  b.add(lathe([[0, 0], [0.045, 0], [0.05, 0.01], [0.055, 0.07], [0.048, 0.075], [0.04, 0.02], [0, 0.02]], 16), '#f4efe4');
  b.cyl(0.042, 0.046, 0.045, '#e8b15a', xf(0, 0.04, 0), 16);
  b.cyl(0.04, 0.04, 0.008, '#c9843a', xf(0, 0.064, 0), 16);
  b.sphere(0.012, '#e2423f', xf(0.01, 0.074, 0.008));
  return b;
}

/** Pillow-shaped foil bag (about 13 x 15 x 5 cm) standing on its bottom edge; label from the decal atlas. */
function chipsBagGeometry(mats: Materials): THREE.BufferGeometry {
  const w = 0.13;
  const h = 0.15;
  const d = 0.05;
  const g = new THREE.BoxGeometry(w, h, d, 8, 10, 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const front = mats.decals.rect('chipsFront');
  const back = mats.decals.rect('chipsBack');
  // BoxGeometry groups: +x, -x, +y, -y, +z, -z. Remap UVs per face into the atlas.
  const groups = g.groups;
  for (let gi = 0; gi < groups.length; gi++) {
    const { start, count } = groups[gi];
    const index = g.index!;
    const rect = gi === 4 ? front : back;
    const seen = new Set<number>();
    for (let k = start; k < start + count; k++) {
      const i = index.getX(k);
      if (seen.has(i)) continue;
      seen.add(i);
      const u = gi === 4 || gi === 5 ? uv.getX(i) : 0.5;
      const v = gi === 4 || gi === 5 ? uv.getY(i) : 0.5;
      uv.setXY(i, rect[0] + u * rect[2], rect[1] + v * rect[3]);
    }
  }
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = x / (w / 2);
    const ny = y / (h / 2);
    // Pillow: thick in the middle, pinched flat at the crimped top and bottom seams.
    const puff = Math.max(0, 1 - nx * nx * 0.55) * Math.max(0, 1 - Math.pow(Math.abs(ny), 3));
    const crimp = Math.abs(ny) > 0.85 ? 0.15 : 1;
    pos.setZ(i, z * puff * crimp + Math.sin(x * 90 + y * 40) * 0.0012);
    pos.setX(i, x * (1 + 0.04 * Math.abs(ny)));
  }
  g.computeVertexNormals();
  // Bottom of the bag at y = 0.
  g.translate(0, h / 2, 0);
  const colors = new Float32Array(pos.count * 3).fill(1);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}
