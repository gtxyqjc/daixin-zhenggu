import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Geometry merging for the toy-block look: every part gets a baked vertex color (and optionally a skin bone),
 * then a whole set of parts becomes one mesh, so the static office costs a handful of draw calls.
 */

export interface BuilderOptions {
  /** Keep part UVs (textured builders). Otherwise every vertex gets `defaultUv`. */
  uv?: boolean;
  defaultUv?: [number, number];
  /** Vertex colors carry alpha (RGBA). */
  alpha?: boolean;
  /** Write skinIndex/skinWeight for rigid skinning (see `skin`). */
  skinned?: boolean;
}

export interface PartOptions {
  /** Vertex alpha when the builder has `alpha`. */
  alpha?: number;
  /** Keep this part's UVs even if the builder does not (used for face decals). */
  keepUv?: boolean;
  /** Offsets UVs into an atlas rect: uv' = rect.xy + uv * rect.zw. */
  uvRect?: [number, number, number, number];
}

const tmpColor = new THREE.Color();
const tmpEuler = new THREE.Euler();
const tmpQuat = new THREE.Quaternion();
const tmpPos = new THREE.Vector3();
const tmpScale = new THREE.Vector3();

/** Matrix from position, XYZ Euler rotation and scale. */
export function xf(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): THREE.Matrix4 {
  tmpEuler.set(rx, ry, rz, 'YXZ');
  tmpQuat.setFromEuler(tmpEuler);
  return new THREE.Matrix4().compose(tmpPos.set(x, y, z), tmpQuat, tmpScale.set(sx, sy, sz));
}

/** Translation + yaw only. */
export function at(x: number, y: number, z: number, yaw = 0): THREE.Matrix4 {
  return xf(x, y, z, 0, yaw, 0);
}

const geoCache = new Map<string, THREE.BufferGeometry>();

function cached(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

/** Rounded box centered at the origin. Radius is clamped to fit the smallest side. */
export function roundedBox(w: number, h: number, d: number, r: number, segments = 2): THREE.BufferGeometry {
  const radius = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  if (radius <= 0.0005) return cached(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
  return cached(`rb${w},${h},${d},${radius},${segments}`, () => new RoundedBoxGeometry(w, h, d, segments, radius));
}

export function cylinder(rTop: number, rBottom: number, h: number, seg = 16, open = false): THREE.BufferGeometry {
  return cached(`c${rTop},${rBottom},${h},${seg},${open}`, () => new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open));
}

export function sphere(r: number, w = 16, h = 12): THREE.BufferGeometry {
  return cached(`s${r},${w},${h}`, () => new THREE.SphereGeometry(r, w, h));
}

/** Capsule along Y centered at the origin (total length = len + 2r). */
export function capsule(r: number, len: number, cap = 4, radial = 10): THREE.BufferGeometry {
  return cached(`cap${r},${len},${cap},${radial}`, () => new THREE.CapsuleGeometry(r, len, cap, radial));
}

export function torus(r: number, tube: number, radial = 8, tubular = 24, arc = Math.PI * 2): THREE.BufferGeometry {
  return cached(`t${r},${tube},${radial},${tubular},${arc}`, () => new THREE.TorusGeometry(r, tube, radial, tubular, arc));
}

/** Flat quad in the XY plane facing +Z. */
export function quad(w: number, h: number): THREE.BufferGeometry {
  return cached(`q${w},${h}`, () => new THREE.PlaneGeometry(w, h));
}

export function lathe(points: [number, number][], seg = 20): THREE.BufferGeometry {
  const key = `l${points.map((p) => p.join(':')).join('|')},${seg}`;
  return cached(key, () => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), seg));
}

/** Transform stack that several builders can share, so nested furniture frames apply to every material. */
export class FrameStack {
  private readonly stack: THREE.Matrix4[] = [new THREE.Matrix4()];

  top(): THREE.Matrix4 {
    return this.stack[this.stack.length - 1];
  }

  run(m: THREE.Matrix4, fn: () => void): void {
    this.stack.push(this.top().clone().multiply(m));
    try {
      fn();
    } finally {
      this.stack.pop();
    }
  }
}

export class MeshBuilder {
  private parts: THREE.BufferGeometry[] = [];
  private readonly opts: Required<BuilderOptions>;
  /** Bone index written into skinIndex for subsequent parts (skinned builders). */
  bone = 0;

  constructor(opts: BuilderOptions = {}, readonly frames: FrameStack = new FrameStack()) {
    this.opts = { uv: false, defaultUv: [0, 0], alpha: false, skinned: false, ...opts };
  }

  get isEmpty(): boolean {
    return this.parts.length === 0;
  }

  /** Vertices added so far (parts keep their order when merged). */
  get vertexCount(): number {
    let n = 0;
    for (const p of this.parts) n += p.attributes.position.count;
    return n;
  }

  /** Runs `fn` with `m` applied on top of the current (shared) frame. */
  frame(m: THREE.Matrix4, fn: () => void): this {
    this.frames.run(m, fn);
    return this;
  }

  add(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4, part: PartOptions = {}): this {
    const g = geometry.index ? geometry.clone() : withIndex(geometry.clone());
    const matrix = m ? this.top().clone().multiply(m) : this.top();
    g.applyMatrix4(matrix);
    if (matrix.determinant() < 0) flipWinding(g);

    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    const n = g.attributes.position.count;
    const keepUv = (this.opts.uv || part.keepUv) && g.attributes.uv;
    if (keepUv && part.uvRect) {
      const uv = g.attributes.uv as THREE.BufferAttribute;
      const [ox, oy, sx, sy] = part.uvRect;
      for (let i = 0; i < n; i++) uv.setXY(i, ox + uv.getX(i) * sx, oy + uv.getY(i) * sy);
    }
    if (!keepUv) {
      const uv = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        uv[i * 2] = this.opts.defaultUv[0];
        uv[i * 2 + 1] = this.opts.defaultUv[1];
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }

    tmpColor.set(color);
    const size = this.opts.alpha ? 4 : 3;
    const colors = new Float32Array(n * size);
    for (let i = 0; i < n; i++) {
      colors[i * size] = tmpColor.r;
      colors[i * size + 1] = tmpColor.g;
      colors[i * size + 2] = tmpColor.b;
      if (size === 4) colors[i * size + 3] = part.alpha ?? 1;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, size));

    if (this.opts.skinned) {
      const idx = new Uint16Array(n * 4);
      const w = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        idx[i * 4] = this.bone;
        w[i * 4] = 1;
      }
      g.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
    }
    this.parts.push(g);
    return this;
  }

  box(w: number, h: number, d: number, color: THREE.ColorRepresentation, m?: THREE.Matrix4, r = 0, part?: PartOptions): this {
    return this.add(roundedBox(w, h, d, r, r > 0.02 ? 2 : 1), color, m, part);
  }

  /** Box resting on y = 0 of the given frame (bottom-center pivot). */
  block(w: number, h: number, d: number, color: THREE.ColorRepresentation, x: number, y: number, z: number, r = 0, yaw = 0): this {
    return this.box(w, h, d, color, xf(x, y + h / 2, z, 0, yaw, 0), r);
  }

  cyl(rTop: number, rBottom: number, h: number, color: THREE.ColorRepresentation, m?: THREE.Matrix4, seg = 16): this {
    return this.add(cylinder(rTop, rBottom, h, seg), color, m);
  }

  sphere(r: number, color: THREE.ColorRepresentation, m?: THREE.Matrix4, w = 14, h = 10): this {
    return this.add(sphere(r, w, h), color, m);
  }

  /** Merges all parts. Returns null when empty. */
  geometry(): THREE.BufferGeometry | null {
    if (this.parts.length === 0) return null;
    const merged = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    if (!merged) throw new Error('MeshBuilder: incompatible parts');
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    return merged;
  }

  build(material: THREE.Material): THREE.Mesh {
    const g = this.geometry() ?? new THREE.BufferGeometry();
    return new THREE.Mesh(g, material);
  }

  private top(): THREE.Matrix4 {
    return this.frames.top();
  }
}

function withIndex(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  const index: number[] = new Array(n);
  for (let i = 0; i < n; i++) index[i] = i;
  g.setIndex(index);
  return g;
}

function flipWinding(g: THREE.BufferGeometry): void {
  const index = g.index;
  if (!index) return;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, a);
  }
  index.needsUpdate = true;
}

/** Owns GPU resources created by a module so the stage can dispose them in one call. */
export class Disposer {
  private items: { dispose(): void }[] = [];
  private objects: THREE.Object3D[] = [];

  track<T extends { dispose(): void }>(item: T): T {
    this.items.push(item);
    return item;
  }

  /** Adds `obj` to `parent` and removes it again on dispose (needed when swapping levels). */
  attach<T extends THREE.Object3D>(parent: THREE.Object3D, obj: T): T {
    parent.add(obj);
    this.objects.push(obj);
    return obj;
  }

  /** Tracks the geometry and material(s) of a mesh. */
  mesh<T extends THREE.Mesh | THREE.Points>(mesh: T): T {
    this.items.push(mesh.geometry);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) this.items.push(m);
    return mesh;
  }

  dispose(): void {
    for (const obj of this.objects) obj.removeFromParent();
    this.objects = [];
    for (const item of this.items) item.dispose();
    this.items = [];
  }
}
