import * as THREE from 'three';
import type { FanDef, GameEvent, LevelDef, SessionState, Surface } from '../game/types';
import { Disposer } from './builder';
import { particleAtlas, Shape } from './textures';

/**
 * Pooled effects in one point-sprite draw (premultiplied alpha, so additive sparks and normal-blended confetti
 * share a pass) plus a few expanding rings. Fed by game events and by the fans' current yaw for wind streaks.
 */
export interface Fx {
  onEvent(e: GameEvent, ctx: FxContext): void;
  update(state: Readonly<SessionState>, dt: number, camera: THREE.PerspectiveCamera, viewportHeight: number): void;
  crumbs(at: THREE.Vector3): void;
  confettiShower(camera: THREE.Camera): void;
  reset(): void;
  dispose(): void;
}

export interface FxContext {
  headPosition(watcherId: string, out: THREE.Vector3): THREE.Vector3 | null;
}

const CAPACITY = 900;
const RINGS = 4;

const CONFETTI = ['#ff5e5b', '#ffd23f', '#3bceac', '#4aa3ff', '#b388ff', '#ff9fb2'].map((c) => new THREE.Color(c));

interface SpawnOpts {
  shape: number;
  color: THREE.Color;
  size: number;
  sizeEnd?: number;
  life: number;
  gravity?: number;
  drag?: number;
  additive?: boolean;
  spin?: number;
  flutter?: number;
  alpha?: number;
  /** Elongated streak: size is recomputed from the screen-space velocity each frame. */
  streak?: boolean;
}

export function createFx(scene: THREE.Scene, level: LevelDef): Fx {
  const disposer = new Disposer();
  const atlas = disposer.track(particleAtlas());

  const pos = new Float32Array(CAPACITY * 3);
  const vel = new Float32Array(CAPACITY * 3);
  const col = new Float32Array(CAPACITY * 4);
  const size = new Float32Array(CAPACITY);
  const shape = new Float32Array(CAPACITY);
  const rot = new Float32Array(CAPACITY);
  const aux = new Float32Array(CAPACITY);
  const add = new Float32Array(CAPACITY);
  const life = new Float32Array(CAPACITY);
  const maxLife = new Float32Array(CAPACITY);
  const size0 = new Float32Array(CAPACITY);
  const size1 = new Float32Array(CAPACITY);
  const gravity = new Float32Array(CAPACITY);
  const drag = new Float32Array(CAPACITY);
  const spin = new Float32Array(CAPACITY);
  const flutter = new Float32Array(CAPACITY);
  const alpha0 = new Float32Array(CAPACITY);
  const streak = new Uint8Array(CAPACITY);
  let cursor = 0;

  const geo = disposer.track(new THREE.BufferGeometry());
  const attr = (arr: Float32Array, n: number) => new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
  const posAttr = attr(pos, 3);
  const colAttr = attr(col, 4);
  const sizeAttr = attr(size, 1);
  const shapeAttr = attr(shape, 1);
  const rotAttr = attr(rot, 1);
  const auxAttr = attr(aux, 1);
  const addAttr = attr(add, 1);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('aColor', colAttr);
  geo.setAttribute('aSize', sizeAttr);
  geo.setAttribute('aShape', shapeAttr);
  geo.setAttribute('aRot', rotAttr);
  geo.setAttribute('aAux', auxAttr);
  geo.setAttribute('aAdd', addAttr);
  geo.setDrawRange(0, CAPACITY);

  const uniforms = { uAtlas: { value: atlas }, uScale: { value: 800 } };
  const mat = disposer.track(
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 aColor;
        attribute float aSize;
        attribute float aShape;
        attribute float aRot;
        attribute float aAux;
        attribute float aAdd;
        uniform float uScale;
        varying vec4 vColor;
        varying float vShape;
        varying float vRot;
        varying float vAux;
        varying float vAdd;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aColor.a <= 0.0 ? 0.0 : clamp(aSize * uScale / max(0.05, -mv.z), 0.0, 256.0);
          vColor = aColor;
          vShape = aShape;
          vRot = aRot;
          vAux = aAux;
          vAdd = aAdd;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uAtlas;
        varying vec4 vColor;
        varying float vShape;
        varying float vRot;
        varying float vAux;
        varying float vAdd;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float c = cos(vRot);
          float s = sin(vRot);
          p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
          p.x /= max(0.12, vAux);
          p += 0.5;
          if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) discard;
          vec2 cell = vec2(mod(vShape, 4.0), floor(vShape / 4.0));
          vec2 uv = vec2((cell.x + p.x) / 4.0, 1.0 - (cell.y + p.y) / 2.0);
          vec4 t = texture2D(uAtlas, uv);
          float a = t.a * vColor.a;
          if (a < 0.003) discard;
          gl_FragColor = vec4(vColor.rgb * t.rgb * a, a * (1.0 - vAdd));
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    }),
  );
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 10;
  disposer.attach(scene, points);

  // Expanding rings (swish, impact).
  const ringGeo = disposer.track(new THREE.RingGeometry(0.85, 1, 48));
  ringGeo.rotateX(-Math.PI / 2);
  const rings = Array.from({ length: RINGS }, () => {
    const m = disposer.track(
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
    );
    const mesh = new THREE.Mesh(ringGeo, m);
    mesh.visible = false;
    mesh.renderOrder = 9;
    disposer.attach(scene, mesh);
    return { mesh, mat: m, t: 1, dur: 0.5, r0: 0.1, r1: 0.4 };
  });
  let ringCursor = 0;

  const tmpColor = new THREE.Color();
  const tmpV = new THREE.Vector3();
  const tmpV2 = new THREE.Vector3();
  const head = new THREE.Vector3();
  const fanAcc = level.fans.map(() => 0);
  // Desk tops particles can land on (axis-aligned footprints; desks are only ever yawed by multiples of PI/2).
  const surfaces = level.colliders
    .filter((c) => c.shape === 'box' && c.prop === 'desk')
    .map((c) => {
      const b = c as Extract<typeof c, { shape: 'box' }>;
      const swap = Math.abs(Math.sin(b.yaw ?? 0)) > 0.7;
      const hx = swap ? b.half.z : b.half.x;
      const hz = swap ? b.half.x : b.half.z;
      return { x0: b.center.x - hx, x1: b.center.x + hx, z0: b.center.z - hz, z1: b.center.z + hz, top: b.center.y + b.half.y };
    });

  function spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, o: SpawnOpts): number {
    const i = cursor;
    cursor = (cursor + 1) % CAPACITY;
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
    vel[i * 3] = vx;
    vel[i * 3 + 1] = vy;
    vel[i * 3 + 2] = vz;
    col[i * 4] = o.color.r;
    col[i * 4 + 1] = o.color.g;
    col[i * 4 + 2] = o.color.b;
    col[i * 4 + 3] = o.alpha ?? 1;
    alpha0[i] = o.alpha ?? 1;
    shape[i] = o.shape;
    size0[i] = o.size;
    size1[i] = o.sizeEnd ?? o.size;
    size[i] = o.size;
    life[i] = o.life;
    maxLife[i] = o.life;
    gravity[i] = o.gravity ?? 0;
    drag[i] = o.drag ?? 0;
    add[i] = o.additive ? 1 : 0;
    spin[i] = o.spin ?? 0;
    rot[i] = Math.random() * Math.PI * 2;
    flutter[i] = o.flutter ?? 0;
    aux[i] = 1;
    streak[i] = o.streak ? 1 : 0;
    return i;
  }

  const rand = (a: number, b: number) => a + Math.random() * (b - a);

  function burst(at: THREE.Vector3, count: number, speed: number, o: SpawnOpts, normal?: THREE.Vector3, spread = 1): void {
    for (let k = 0; k < count; k++) {
      tmpV.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize();
      if (normal) tmpV.addScaledVector(normal, 1.2 / spread).normalize();
      const sp = speed * rand(0.5, 1);
      spawn(at.x, at.y, at.z, tmpV.x * sp, tmpV.y * sp, tmpV.z * sp, o);
    }
  }

  function ring(at: THREE.Vector3, color: string, r0: number, r1: number, dur: number): void {
    const r = rings[ringCursor];
    ringCursor = (ringCursor + 1) % RINGS;
    r.mesh.position.copy(at);
    r.mat.color.set(color);
    r.t = 0;
    r.dur = dur;
    r.r0 = r0;
    r.r1 = r1;
    r.mesh.visible = true;
  }

  const surfaceDust: Record<Surface, string> = {
    floor: '#c9c2b4',
    desk: '#e8d6bd',
    wall: '#efe4d2',
    glass: '#dff6ff',
    bin: '#d9e2e8',
    character: '#ffffff',
    soft: '#8fd17a',
  };

  function onEvent(e: GameEvent, ctx: FxContext): void {
    switch (e.type) {
      case 'projectileBounce': {
        const k = THREE.MathUtils.clamp(e.impactSpeed / 6, 0.15, 1);
        tmpV.set(e.pos.x, e.pos.y, e.pos.z);
        tmpV2.set(e.normal.x, e.normal.y, e.normal.z);
        const n = Math.round(3 + k * 7);
        burst(tmpV, n, 0.8 + k * 1.6, {
          shape: Shape.Square,
          color: tmpColor.set('#fbf8f0'),
          size: 0.018,
          life: 0.7,
          gravity: 4,
          drag: 2,
          spin: 8,
          flutter: 10,
        }, tmpV2, 1.4);
        if (e.surface === 'glass') {
          spawn(tmpV.x, tmpV.y, tmpV.z, 0, 0, 0, { shape: Shape.Twinkle, color: tmpColor.set('#ffffff'), size: 0.12, sizeEnd: 0.02, life: 0.35, additive: true, spin: 3 });
        } else if (e.surface === 'soft') {
          burst(tmpV, 4, 1, { shape: Shape.Crumb, color: tmpColor.set('#7cc46a'), size: 0.02, life: 0.8, gravity: 3, drag: 2.5, spin: 6, flutter: 8 }, tmpV2);
        } else {
          for (let i = 0; i < 2 + Math.round(k * 3); i++) {
            spawn(tmpV.x + rand(-0.03, 0.03), tmpV.y + 0.01, tmpV.z + rand(-0.03, 0.03), rand(-0.3, 0.3), rand(0.1, 0.4), rand(-0.3, 0.3), {
              shape: Shape.Soft,
              color: tmpColor.set(surfaceDust[e.surface]),
              size: 0.06 * k + 0.03,
              sizeEnd: 0.16 * k + 0.06,
              life: 0.55,
              drag: 3,
              alpha: 0.55,
            });
          }
        }
        break;
      }
      case 'binRim': {
        tmpV.set(e.pos.x, e.pos.y, e.pos.z);
        burst(tmpV, 9, 2.2, { shape: Shape.Spark, color: tmpColor.set('#ffe27a'), size: 0.05, sizeEnd: 0.01, life: 0.3, gravity: 3, additive: true, streak: true });
        spawn(tmpV.x, tmpV.y, tmpV.z, 0, 0, 0, { shape: Shape.Twinkle, color: tmpColor.set('#fff6c8'), size: 0.16, sizeEnd: 0.02, life: 0.3, additive: true, spin: 4 });
        break;
      }
      case 'binScore': {
        const bin = level.bins.find((b) => b.id === e.binId);
        if (!bin) break;
        const top = tmpV.set(bin.base.x, bin.base.y + bin.height + 0.02, bin.base.z);
        const swish = e.rimTouches === 0;
        const far = bin.base.z < -6;
        const scale = far ? 1.8 : 1;
        for (let i = 0; i < (swish ? 46 : 32); i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = rand(1.4, 2.8) * Math.sqrt(scale);
          spawn(top.x, top.y, top.z, Math.cos(a) * sp * 0.45, rand(2.2, 3.6) * Math.sqrt(scale), Math.sin(a) * sp * 0.45, {
            shape: Shape.Square,
            color: CONFETTI[i % CONFETTI.length],
            size: 0.035 * scale,
            life: 1.6,
            gravity: 5,
            drag: 2.2,
            spin: rand(-10, 10),
            flutter: rand(8, 16),
          });
        }
        burst(top, 10, 1.4 * scale, { shape: Shape.Star, color: tmpColor.set('#ffd23f'), size: 0.06 * scale, sizeEnd: 0.02, life: 0.7, gravity: 1, drag: 2, spin: 5, additive: true });
        ring(top, swish ? '#ffe066' : '#ffffff', bin.radius * 0.8, bin.radius * (swish ? 4.2 : 3), 0.55);
        if (swish) ring(tmpV2.copy(top).setY(top.y + 0.05), '#ffffff', bin.radius, bin.radius * 2.6, 0.4);
        break;
      }
      case 'targetHit': {
        tmpV.set(e.pos.x, e.pos.y, e.pos.z);
        const target = level.targets.find((t) => t.id === e.targetId);
        burst(tmpV, 8, 1.8, { shape: Shape.Star, color: tmpColor.set('#ffd23f'), size: 0.07, sizeEnd: 0.02, life: 0.6, gravity: 1.5, drag: 2, spin: 6, additive: true });
        spawn(tmpV.x, tmpV.y, tmpV.z, 0, 0, 0, { shape: Shape.Twinkle, color: tmpColor.set('#ffffff'), size: 0.3, sizeEnd: 0.05, life: 0.25, additive: true });
        if (target?.kind === 'cup') {
          burst(tmpV, 14, 1.4, { shape: Shape.Soft, color: tmpColor.set('#6b4226'), size: 0.025, life: 0.6, gravity: 6, drag: 1 }, tmpV2.set(0, 1, 0));
        } else if (target?.kind === 'head' && e.watcherId) {
          // Cartoon dizzy stars orbiting the head.
          const h = ctx.headPosition(e.watcherId, head) ?? tmpV;
          for (let i = 0; i < 4; i++) {
            const idx = spawn(h.x, h.y + 0.22, h.z, 0, 0, 0, { shape: Shape.Star, color: tmpColor.set('#ffe14d'), size: 0.07, life: 1.6, spin: 3, additive: false });
            orbit.set(idx, { cx: h.x, cy: h.y + 0.2, cz: h.z, r: 0.17, a: (i / 4) * Math.PI * 2, w: 6 });
          }
        }
        break;
      }
      case 'caught': {
        const h = ctx.headPosition(e.watcherId, head);
        if (h) burst(h, 12, 1.2, { shape: Shape.Spark, color: tmpColor.set('#ff4d4d'), size: 0.08, sizeEnd: 0.02, life: 0.5, additive: true, drag: 2 });
        break;
      }
      case 'spotted': {
        const h = ctx.headPosition(e.watcherId, head);
        if (h) spawn(h.x, h.y + 0.1, h.z, 0, 0, 0, { shape: Shape.Twinkle, color: tmpColor.set('#ff6b6b'), size: 0.35, sizeEnd: 0.1, life: 0.3, additive: true });
        break;
      }
      default:
        break;
    }
  }

  const orbit = new Map<number, { cx: number; cy: number; cz: number; r: number; a: number; w: number }>();

  function emitWind(state: Readonly<SessionState>, dt: number): void {
    state.fans.forEach((f, i) => {
      const def: FanDef | undefined = level.fans[i];
      if (!def || !f.on) return;
      fanAcc[i] += dt * 11;
      while (fanAcc[i] >= 1) {
        fanAcc[i] -= 1;
        const a = f.yaw + rand(-1, 1) * def.coneHalfAngle * 0.7;
        const dx = -Math.sin(a);
        const dz = -Math.cos(a);
        const sp = def.airSpeed * rand(0.55, 0.8);
        const ox = rand(-0.12, 0.12);
        const oy = rand(-0.12, 0.12);
        spawn(def.head.x + dx * 0.15 + dz * ox, def.head.y + oy, def.head.z + dz * 0.15 - dx * ox, dx * sp, rand(-0.05, 0.12), dz * sp, {
          shape: Shape.Streak,
          color: tmpColor.set('#ffffff'),
          size: 0.2,
          life: (def.reach / sp) * rand(0.5, 0.85),
          drag: 0.2,
          alpha: 0.42,
          streak: true,
        });
      }
    });
  }

  const proj = new THREE.Vector3();
  const proj2 = new THREE.Vector3();

  function update(state: Readonly<SessionState>, dt: number, camera: THREE.PerspectiveCamera, viewportHeight: number): void {
    emitWind(state, dt);
    uniforms.uScale.value = viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    camera.updateMatrixWorld();
    for (let i = 0; i < CAPACITY; i++) {
      if (life[i] <= 0) {
        if (col[i * 4 + 3] !== 0) col[i * 4 + 3] = 0;
        continue;
      }
      life[i] -= dt;
      const t = 1 - Math.max(0, life[i]) / maxLife[i];
      const o = orbit.get(i);
      if (o) {
        o.a += o.w * dt;
        pos[i * 3] = o.cx + Math.cos(o.a) * o.r;
        pos[i * 3 + 1] = o.cy + Math.sin(o.a * 2) * 0.02;
        pos[i * 3 + 2] = o.cz + Math.sin(o.a) * o.r;
        if (life[i] <= 0) orbit.delete(i);
      } else {
        const d = Math.exp(-drag[i] * dt);
        vel[i * 3] *= d;
        vel[i * 3 + 1] = vel[i * 3 + 1] * d - gravity[i] * dt;
        vel[i * 3 + 2] *= d;
        const prevY = pos[i * 3 + 1];
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        if (gravity[i] > 0 && vel[i * 3 + 1] < 0) {
          let ground = 0.005;
          const x = pos[i * 3];
          const z = pos[i * 3 + 2];
          for (const s of surfaces) {
            if (x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1 && prevY >= s.top) ground = Math.max(ground, s.top + 0.004);
          }
          if (pos[i * 3 + 1] < ground) {
            pos[i * 3 + 1] = ground;
            vel[i * 3] *= 0.3;
            vel[i * 3 + 1] = 0;
            vel[i * 3 + 2] *= 0.3;
          }
        }
      }
      rot[i] += spin[i] * dt;
      if (flutter[i] > 0) aux[i] = Math.abs(Math.cos(maxLife[i] * 13.7 + t * flutter[i]));
      size[i] = size0[i] + (size1[i] - size0[i]) * t;
      const fadeIn = Math.min(1, t * 8);
      const fadeOut = 1 - smooth(0.6, 1, t);
      col[i * 4 + 3] = alpha0[i] * fadeIn * fadeOut;
      if (streak[i]) {
        // Orient along screen-space velocity; stretch with apparent speed.
        proj.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).project(camera);
        proj2.set(pos[i * 3] + vel[i * 3] * 0.06, pos[i * 3 + 1] + vel[i * 3 + 1] * 0.06, pos[i * 3 + 2] + vel[i * 3 + 2] * 0.06).project(camera);
        const sx = (proj2.x - proj.x) * camera.aspect;
        const sy = proj2.y - proj.y;
        rot[i] = Math.atan2(sy, sx);
        const len = Math.hypot(sx, sy);
        aux[i] = THREE.MathUtils.clamp(0.25 + len * 6, 0.25, 1);
      }
    }
    for (const r of rings) {
      if (!r.mesh.visible) continue;
      r.t += dt / r.dur;
      if (r.t >= 1) {
        r.mesh.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - r.t, 3);
      r.mesh.scale.setScalar(r.r0 + (r.r1 - r.r0) * e);
      r.mat.opacity = (1 - r.t) * 0.9;
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    sizeAttr.needsUpdate = true;
    shapeAttr.needsUpdate = true;
    rotAttr.needsUpdate = true;
    auxAttr.needsUpdate = true;
    addAttr.needsUpdate = true;
  }

  return {
    onEvent,
    update,
    crumbs(at) {
      for (let k = 0; k < 7; k++) {
        spawn(at.x + rand(-0.02, 0.02), at.y, at.z + rand(-0.02, 0.02), rand(-0.25, 0.25), rand(0.1, 0.5), rand(-0.3, 0.05), {
          shape: Shape.Crumb,
          color: tmpColor.set(k % 2 ? '#f6c453' : '#e9a93a'),
          size: 0.012,
          life: 0.9,
          gravity: 6,
          drag: 1,
          spin: rand(-8, 8),
        });
      }
    },
    confettiShower(camera) {
      tmpV.set(0, 0, -1.4).applyQuaternion(camera.quaternion).add(camera.position);
      for (let i = 0; i < 90; i++) {
        spawn(tmpV.x + rand(-0.6, 0.6), tmpV.y + rand(0.5, 0.9), tmpV.z + rand(-0.3, 0.3), rand(-0.3, 0.3), rand(-0.2, 0.6), rand(-0.2, 0.2), {
          shape: Shape.Square,
          color: CONFETTI[i % CONFETTI.length],
          size: 0.03,
          life: 2.4,
          gravity: 1.6,
          drag: 1.6,
          spin: rand(-8, 8),
          flutter: rand(8, 16),
        });
      }
    },
    reset() {
      life.fill(0);
      orbit.clear();
      for (const r of rings) r.mesh.visible = false;
    },
    dispose() {
      disposer.dispose();
    },
  };
}

function smooth(a: number, b: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
