import * as THREE from 'three';
import { ITEM_SPECS } from '../game/constants';
import { mulberry32 } from '../game/rng';
import type { ProjectileState, SessionState } from '../game/types';
import { Disposer } from './builder';
import type { Materials } from './materials';

/**
 * Crumpled paper balls (one InstancedMesh, flat-shaded lined paper), interpolated with `alpha`, plus soft ribbon
 * trails behind flying balls (one dynamic mesh for all trails).
 */
export interface Projectiles {
  update(state: Readonly<SessionState>, alpha: number, camera: THREE.Camera, dt: number): void;
  /** Interpolated position of the newest flying projectile (for camera framing), or null. */
  readonly focus: THREE.Vector3 | null;
  reset(): void;
  dispose(): void;
}

const MAX_BALLS = 40;
const TRAILS = 6;
const TRAIL_POINTS = 18;

/** Unit-radius crumpled ball: jittered icosphere (shared vertices move together so it stays closed). */
export function crumpledBallGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const rng = mulberry32(42);
  const offsets = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let k = offsets.get(key);
    if (k === undefined) {
      k = 0.78 + rng() * 0.36;
      offsets.set(key, k);
    }
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.94, pos.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

export function createProjectiles(scene: THREE.Scene, mats: Materials, ballGeometry: THREE.BufferGeometry): Projectiles {
  const disposer = new Disposer();
  const mesh = new THREE.InstancedMesh(ballGeometry, mats.paper, MAX_BALLS);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  disposer.track({ dispose: () => mesh.dispose() });

  const sugarGeo = disposer.track(new THREE.BoxGeometry(1.7, 1.7, 1.7));
  const sugarMesh = new THREE.InstancedMesh(sugarGeo, mats.sugar, MAX_BALLS);
  sugarMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sugarMesh.castShadow = true;
  sugarMesh.receiveShadow = true;
  sugarMesh.frustumCulled = false;
  sugarMesh.count = 0;
  scene.add(sugarMesh);
  disposer.track({ dispose: () => sugarMesh.dispose() });

  // Trails: each is a camera-facing strip of TRAIL_POINTS samples.
  const vertCount = TRAILS * TRAIL_POINTS * 2;
  const positions = new Float32Array(vertCount * 3);
  const alphas = new Float32Array(vertCount);
  const indices: number[] = [];
  for (let t = 0; t < TRAILS; t++) {
    for (let i = 0; i < TRAIL_POINTS - 1; i++) {
      const a = (t * TRAIL_POINTS + i) * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const trailGeo = disposer.track(new THREE.BufferGeometry());
  const posAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const alphaAttr = new THREE.BufferAttribute(alphas, 1).setUsage(THREE.DynamicDrawUsage);
  trailGeo.setAttribute('position', posAttr);
  trailGeo.setAttribute('aAlpha', alphaAttr);
  trailGeo.setIndex(indices);
  const trailMat = disposer.track(
    new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        varying float vA;
        void main() {
          vA = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vA;
        void main() {
          gl_FragColor = vec4(1.0, 0.98, 0.94, vA * 0.55);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const trailMesh = new THREE.Mesh(trailGeo, trailMat);
  trailMesh.frustumCulled = false;
  trailMesh.renderOrder = 4;
  scene.add(trailMesh);

  interface Trail {
    id: number;
    points: THREE.Vector3[];
    count: number;
    fade: number;
  }
  const trails: Trail[] = Array.from({ length: TRAILS }, () => ({
    id: -1,
    points: Array.from({ length: TRAIL_POINTS }, () => new THREE.Vector3()),
    count: 0,
    fade: 0,
  }));

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const side = new THREE.Vector3();
  const toCam = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const focus = new THREE.Vector3();
  let hasFocus = false;
  const live = new Set<number>();

  function lerpPos(proj: ProjectileState, alpha: number, out: THREE.Vector3): THREE.Vector3 {
    const a = proj.prevPos;
    const b = proj.pos;
    return out.set(a.x + (b.x - a.x) * alpha, a.y + (b.y - a.y) * alpha, a.z + (b.z - a.z) * alpha);
  }

  function trailFor(id: number): Trail | null {
    const existing = trails.find((tr) => tr.id === id);
    if (existing) return existing;
    const free = trails.find((tr) => tr.id === -1 || tr.fade <= 0);
    if (!free) return null;
    free.id = id;
    free.count = 0;
    free.fade = 1;
    return free;
  }

  return {
    get focus() {
      return hasFocus ? focus : null;
    },
    update(state, alpha, camera, dt) {
      const list = state.projectiles;
      let n = 0;
      let ns = 0;
      hasFocus = false;
      let newest = -1;
      live.clear();
      for (const proj of list) {
        lerpPos(proj, alpha, p);
        const r = ITEM_SPECS[proj.kind]?.radius ?? 0.045;
        e.set(proj.rot.x, proj.rot.y, proj.rot.z, 'XYZ');
        q.setFromEuler(e);
        s.setScalar(r);
        m.compose(p, q, s);
        if (proj.kind === 'sugar') {
          if (ns < MAX_BALLS) sugarMesh.setMatrixAt(ns++, m);
        } else if (n < MAX_BALLS) {
          mesh.setMatrixAt(n++, m);
        }
        if (!proj.resting) {
          live.add(proj.id);
          if (proj.age > 0.08 && proj.id > newest) {
            newest = proj.id;
            focus.copy(p);
            hasFocus = true;
          }
          const tr = trailFor(proj.id);
          if (tr) {
            tr.fade = 1;
            const last = tr.count > 0 ? tr.points[0] : null;
            if (!last || last.distanceToSquared(p) > 0.0004) {
              for (let i = TRAIL_POINTS - 1; i > 0; i--) tr.points[i].copy(tr.points[i - 1]);
              tr.points[0].copy(p);
              tr.count = Math.min(TRAIL_POINTS, tr.count + 1);
            } else {
              tr.points[0].copy(p);
            }
          }
        }
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      sugarMesh.count = ns;
      sugarMesh.instanceMatrix.needsUpdate = true;

      // Build trail strips.
      trails.forEach((tr, ti) => {
        if (tr.id !== -1 && !live.has(tr.id)) tr.fade = Math.max(0, tr.fade - dt * 4);
        if (tr.fade <= 0) tr.id = -1;
        for (let i = 0; i < TRAIL_POINTS; i++) {
          const vi = (ti * TRAIL_POINTS + i) * 2;
          const valid = tr.id !== -1 && i < tr.count;
          const pt = tr.points[Math.min(i, Math.max(0, tr.count - 1))];
          const next = tr.points[Math.min(i + 1, Math.max(0, tr.count - 1))];
          const prev = tr.points[Math.max(0, i - 1)];
          tangent.copy(prev).sub(next);
          if (tangent.lengthSq() < 1e-10) tangent.set(0, 0, -1);
          toCam.copy(camera.position).sub(pt);
          side.copy(tangent).cross(toCam).normalize();
          const k = i / (TRAIL_POINTS - 1);
          const width = valid ? 0.026 * (1 - k) : 0;
          for (let j = 0; j < 2; j++) {
            const sign = j === 0 ? 1 : -1;
            positions[(vi + j) * 3] = pt.x + side.x * width * sign;
            positions[(vi + j) * 3 + 1] = pt.y + side.y * width * sign;
            positions[(vi + j) * 3 + 2] = pt.z + side.z * width * sign;
            alphas[vi + j] = valid ? (1 - k) * tr.fade : 0;
          }
        }
      });
      posAttr.needsUpdate = true;
      alphaAttr.needsUpdate = true;
    },
    reset() {
      for (const tr of trails) {
        tr.id = -1;
        tr.count = 0;
        tr.fade = 0;
      }
    },
    dispose() {
      disposer.dispose();
    },
  };
}
