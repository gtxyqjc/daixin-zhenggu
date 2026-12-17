import * as THREE from 'three';
import { MeshBuilder } from './builder';

/**
 * Rigid skinning for procedural characters and hands: parts are authored in their bone's local frame and bound
 * 100% to that bone, then everything is merged into a single SkinnedMesh (one draw call per character).
 * Bone inverses are identity, so a vertex ends up at `bone.matrixWorld * localPosition`.
 */

export interface BoneSpec {
  name: string;
  parent: string | null;
  pos: [number, number, number];
}

export interface Rig {
  mesh: THREE.SkinnedMesh;
  bones: Record<string, THREE.Bone>;
  root: THREE.Bone;
}

export class RigBuilder {
  readonly builder: MeshBuilder;
  private readonly specs: BoneSpec[];
  private readonly index = new Map<string, number>();

  constructor(specs: BoneSpec[], defaultUv: [number, number]) {
    this.specs = specs;
    specs.forEach((s, i) => this.index.set(s.name, i));
    this.builder = new MeshBuilder({ skinned: true, defaultUv });
  }

  /** Subsequent parts are bound to `bone`. */
  on(bone: string): MeshBuilder {
    const i = this.index.get(bone);
    if (i === undefined) throw new Error(`unknown bone ${bone}`);
    this.builder.bone = i;
    return this.builder;
  }

  build(material: THREE.Material): Rig {
    const bones = this.specs.map((s) => {
      const b = new THREE.Bone();
      b.name = s.name;
      b.position.set(...s.pos);
      b.rotation.order = 'YXZ';
      return b;
    });
    this.specs.forEach((s, i) => {
      if (s.parent) bones[this.index.get(s.parent)!].add(bones[i]);
    });
    const geometry = this.builder.geometry() ?? new THREE.BufferGeometry();
    const mesh = new THREE.SkinnedMesh(geometry, material);
    const root = bones[0];
    mesh.add(root);
    const skeleton = new THREE.Skeleton(
      bones,
      bones.map(() => new THREE.Matrix4()),
    );
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.frustumCulled = false;
    const byName: Record<string, THREE.Bone> = {};
    for (const b of bones) byName[b.name] = b;
    return { mesh, bones: byName, root };
  }
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpQ2 = new THREE.Quaternion();
const DOWN = new THREE.Vector3(0, -1, 0);

/**
 * Analytic two-bone IK. `upper` and `lower` are bones whose rest direction is local -Y; `lower` is a child of
 * `upper` positioned at (0, -lenA, 0). Aims the chain so the end of `lower` (at -lenB) reaches `target` (world),
 * bending toward `pole` (world direction).
 */
export function solveTwoBone(upper: THREE.Bone, lower: THREE.Bone, lenA: number, lenB: number, target: THREE.Vector3, pole: THREE.Vector3): void {
  const parent = upper.parent;
  if (!parent) return;
  parent.updateWorldMatrix(true, false);
  const shoulder = tmpA.copy(upper.position).applyMatrix4(parent.matrixWorld);
  const toTarget = tmpB.copy(target).sub(shoulder);
  const dist = THREE.MathUtils.clamp(toTarget.length(), Math.abs(lenA - lenB) + 1e-3, lenA + lenB - 1e-3);
  const dir = toTarget.normalize();
  // Angle at the shoulder between the target direction and the upper bone.
  const cosA = (lenA * lenA + dist * dist - lenB * lenB) / (2 * lenA * dist);
  const angA = Math.acos(THREE.MathUtils.clamp(cosA, -1, 1));
  const bend = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (bend.lengthSq() < 1e-8) bend.set(0, 0, 1).addScaledVector(dir, -dir.z);
  bend.normalize();
  const upperDir = dir.clone().multiplyScalar(Math.cos(angA)).addScaledVector(bend, Math.sin(angA)).normalize();
  const elbow = shoulder.clone().addScaledVector(upperDir, lenA);
  const lowerDir = target.clone().sub(elbow);
  if (lowerDir.lengthSq() < 1e-10) lowerDir.copy(upperDir);
  lowerDir.normalize();

  // Upper: rotate local -Y onto upperDir expressed in the parent's frame.
  parent.getWorldQuaternion(tmpQ);
  const invParent = tmpQ.clone().invert();
  const upperLocal = upperDir.clone().applyQuaternion(invParent);
  upper.quaternion.setFromUnitVectors(DOWN, upperLocal);
  // Lower: in the upper bone's frame.
  tmpQ2.copy(tmpQ).multiply(upper.quaternion).invert();
  const lowerLocal = lowerDir.applyQuaternion(tmpQ2);
  lower.quaternion.setFromUnitVectors(DOWN, lowerLocal);
}
