import type { Collider, Vec3 } from './types';

/**
 * Collision shapes in flat numeric form plus the two queries the simulation needs: sphere contact (projectiles)
 * and segment intersection (line of sight).
 */

/** Oriented box: center, half extents in the local frame, and the cos/sin of its yaw around +Y. */
export interface BoxShape {
  kind: 'box';
  cx: number;
  cy: number;
  cz: number;
  hx: number;
  hy: number;
  hz: number;
  cos: number;
  sin: number;
}

export interface SphereShape {
  kind: 'sphere';
  cx: number;
  cy: number;
  cz: number;
  r: number;
}

/** Vertical cylinder between y0 and y1. */
export interface CylinderShape {
  kind: 'cylinder';
  cx: number;
  cz: number;
  y0: number;
  y1: number;
  r: number;
}

export type Shape = BoxShape | SphereShape | CylinderShape;

export interface Aabb {
  min: Vec3;
  max: Vec3;
}

/** Contact of a sphere against a shape: unit normal pointing out of the shape, and penetration depth. */
export interface Contact {
  nx: number;
  ny: number;
  nz: number;
  depth: number;
}

export function emptyContact(): Contact {
  return { nx: 0, ny: 1, nz: 0, depth: 0 };
}

export function shapeOf(c: Collider): Shape {
  switch (c.shape) {
    case 'box': {
      const yaw = c.yaw ?? 0;
      return {
        kind: 'box',
        cx: c.center.x,
        cy: c.center.y,
        cz: c.center.z,
        hx: c.half.x,
        hy: c.half.y,
        hz: c.half.z,
        cos: Math.cos(yaw),
        sin: Math.sin(yaw),
      };
    }
    case 'sphere':
      return { kind: 'sphere', cx: c.center.x, cy: c.center.y, cz: c.center.z, r: c.radius };
    case 'cylinder':
      return { kind: 'cylinder', cx: c.base.x, cz: c.base.z, y0: c.base.y, y1: c.base.y + c.height, r: c.radius };
  }
}

export function shapeAabb(s: Shape): Aabb {
  switch (s.kind) {
    case 'box': {
      const ex = Math.abs(s.cos) * s.hx + Math.abs(s.sin) * s.hz;
      const ez = Math.abs(s.sin) * s.hx + Math.abs(s.cos) * s.hz;
      return {
        min: { x: s.cx - ex, y: s.cy - s.hy, z: s.cz - ez },
        max: { x: s.cx + ex, y: s.cy + s.hy, z: s.cz + ez },
      };
    }
    case 'sphere':
      return {
        min: { x: s.cx - s.r, y: s.cy - s.r, z: s.cz - s.r },
        max: { x: s.cx + s.r, y: s.cy + s.r, z: s.cz + s.r },
      };
    case 'cylinder':
      return {
        min: { x: s.cx - s.r, y: s.y0, z: s.cz - s.r },
        max: { x: s.cx + s.r, y: s.y1, z: s.cz + s.r },
      };
  }
}

/** True when a sphere of radius `r` at `p` may touch the box `b` (cheap reject). */
export function nearAabb(b: Aabb, p: Vec3, r: number): boolean {
  return (
    p.x + r >= b.min.x &&
    p.x - r <= b.max.x &&
    p.y + r >= b.min.y &&
    p.y - r <= b.max.y &&
    p.z + r >= b.min.z &&
    p.z - r <= b.max.z
  );
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Sphere (center p, radius r) against a shape. Writes `out` and returns true on overlap. */
export function sphereContact(s: Shape, p: Vec3, r: number, out: Contact): boolean {
  switch (s.kind) {
    case 'box':
      return boxContact(s, p, r, out);
    case 'sphere':
      return ballContact(s, p, r, out);
    case 'cylinder':
      return cylinderContact(s, p, r, out);
  }
}

function boxContact(b: BoxShape, p: Vec3, r: number, out: Contact): boolean {
  const dx = p.x - b.cx;
  const dz = p.z - b.cz;
  const lx = b.cos * dx - b.sin * dz;
  const ly = p.y - b.cy;
  const lz = b.sin * dx + b.cos * dz;
  const ex = lx - clamp(lx, -b.hx, b.hx);
  const ey = ly - clamp(ly, -b.hy, b.hy);
  const ez = lz - clamp(lz, -b.hz, b.hz);
  const d2 = ex * ex + ey * ey + ez * ez;
  if (d2 > r * r) return false;

  let nx = 0;
  let ny = 0;
  let nz = 0;
  if (d2 > 1e-14) {
    const d = Math.sqrt(d2);
    nx = ex / d;
    ny = ey / d;
    nz = ez / d;
    out.depth = r - d;
  } else {
    // Center inside the box: leave through the nearest face.
    const px = b.hx - Math.abs(lx);
    const py = b.hy - Math.abs(ly);
    const pz = b.hz - Math.abs(lz);
    if (px <= py && px <= pz) {
      nx = lx < 0 ? -1 : 1;
      out.depth = r + px;
    } else if (py <= pz) {
      ny = ly < 0 ? -1 : 1;
      out.depth = r + py;
    } else {
      nz = lz < 0 ? -1 : 1;
      out.depth = r + pz;
    }
  }
  out.nx = b.cos * nx + b.sin * nz;
  out.ny = ny;
  out.nz = -b.sin * nx + b.cos * nz;
  return true;
}

function ballContact(s: SphereShape, p: Vec3, r: number, out: Contact): boolean {
  const dx = p.x - s.cx;
  const dy = p.y - s.cy;
  const dz = p.z - s.cz;
  const d2 = dx * dx + dy * dy + dz * dz;
  const reach = s.r + r;
  if (d2 > reach * reach) return false;
  const d = Math.sqrt(d2);
  if (d < 1e-9) {
    out.nx = 0;
    out.ny = 1;
    out.nz = 0;
  } else {
    out.nx = dx / d;
    out.ny = dy / d;
    out.nz = dz / d;
  }
  out.depth = reach - d;
  return true;
}

function cylinderContact(c: CylinderShape, p: Vec3, r: number, out: Contact): boolean {
  const dx = p.x - c.cx;
  const dz = p.z - c.cz;
  const rho = Math.hypot(dx, dz);
  const ux = rho > 1e-9 ? dx / rho : 1;
  const uz = rho > 1e-9 ? dz / rho : 0;

  if (rho <= c.r && p.y >= c.y0 && p.y <= c.y1) {
    const side = c.r - rho;
    const top = c.y1 - p.y;
    const bottom = p.y - c.y0;
    if (side <= top && side <= bottom) {
      out.nx = ux;
      out.ny = 0;
      out.nz = uz;
      out.depth = side + r;
    } else if (top <= bottom) {
      out.nx = 0;
      out.ny = 1;
      out.nz = 0;
      out.depth = top + r;
    } else {
      out.nx = 0;
      out.ny = -1;
      out.nz = 0;
      out.depth = bottom + r;
    }
    return true;
  }

  const er = rho - Math.min(rho, c.r);
  const ey = p.y - clamp(p.y, c.y0, c.y1);
  const d2 = er * er + ey * ey;
  if (d2 > r * r) return false;
  const d = Math.sqrt(d2);
  out.nx = (ux * er) / d;
  out.ny = ey / d;
  out.nz = (uz * er) / d;
  out.depth = r - d;
  return true;
}

/** True when the segment a-b intersects the shape. */
export function segmentHitsShape(s: Shape, a: Vec3, b: Vec3): boolean {
  switch (s.kind) {
    case 'box':
      return segmentHitsBox(s, a, b);
    case 'sphere':
      return segmentHitsBall(s, a, b);
    case 'cylinder':
      return segmentHitsCylinder(s, a, b);
  }
}

/** Clips the parameter range [t0, t1] by the slab lo <= o + t*d <= hi. Returns null when empty. */
function clipSlab(o: number, d: number, lo: number, hi: number, range: [number, number]): [number, number] | null {
  if (Math.abs(d) < 1e-12) return o < lo || o > hi ? null : range;
  let ta = (lo - o) / d;
  let tb = (hi - o) / d;
  if (ta > tb) [ta, tb] = [tb, ta];
  const t0 = Math.max(range[0], ta);
  const t1 = Math.min(range[1], tb);
  return t0 <= t1 ? [t0, t1] : null;
}

function segmentHitsBox(s: BoxShape, a: Vec3, b: Vec3): boolean {
  const ax = a.x - s.cx;
  const az = a.z - s.cz;
  const bx = b.x - s.cx;
  const bz = b.z - s.cz;
  const lax = s.cos * ax - s.sin * az;
  const laz = s.sin * ax + s.cos * az;
  const lbx = s.cos * bx - s.sin * bz;
  const lbz = s.sin * bx + s.cos * bz;
  let range: [number, number] | null = [0, 1];
  range = clipSlab(lax, lbx - lax, -s.hx, s.hx, range);
  if (range) range = clipSlab(a.y - s.cy, b.y - a.y, -s.hy, s.hy, range);
  if (range) range = clipSlab(laz, lbz - laz, -s.hz, s.hz, range);
  return range !== null;
}

function segmentHitsBall(s: SphereShape, a: Vec3, b: Vec3): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const l2 = dx * dx + dy * dy + dz * dz;
  const t = l2 > 0 ? clamp(((s.cx - a.x) * dx + (s.cy - a.y) * dy + (s.cz - a.z) * dz) / l2, 0, 1) : 0;
  const ex = a.x + dx * t - s.cx;
  const ey = a.y + dy * t - s.cy;
  const ez = a.z + dz * t - s.cz;
  return ex * ex + ey * ey + ez * ez <= s.r * s.r;
}

function segmentHitsCylinder(s: CylinderShape, a: Vec3, b: Vec3): boolean {
  let range: [number, number] | null = clipSlab(a.y, b.y - a.y, s.y0, s.y1, [0, 1]);
  if (!range) return false;
  const ox = a.x - s.cx;
  const oz = a.z - s.cz;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const qa = dx * dx + dz * dz;
  const qb = 2 * (ox * dx + oz * dz);
  const qc = ox * ox + oz * oz - s.r * s.r;
  if (qa < 1e-12) return qc <= 0;
  const disc = qb * qb - 4 * qa * qc;
  if (disc < 0) return false;
  const sq = Math.sqrt(disc);
  range = clipSlab(0, 1, (-qb - sq) / (2 * qa), (-qb + sq) / (2 * qa), range);
  return range !== null;
}
