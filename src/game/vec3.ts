import type { Vec3 } from './types';

/**
 * Small Vec3 helpers over plain `{ x, y, z }` objects (structurally compatible with THREE.Vector3 for reads).
 * Functions return new objects unless the name ends in `To`, which writes into `out` and returns it
 * (use those in per-step hot loops).
 */

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function clone(a: Vec3): Vec3 {
  return { x: a.x, y: a.y, z: a.z };
}

export function setTo(out: Vec3, x: number, y: number, z: number): Vec3 {
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

export function copyTo(out: Vec3, a: Vec3): Vec3 {
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
  return out;
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

/** a + b * s */
export function addScaled(a: Vec3, b: Vec3, s: number): Vec3 {
  return { x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s };
}

/** out += b * s */
export function addScaledTo(out: Vec3, b: Vec3, s: number): Vec3 {
  out.x += b.x * s;
  out.y += b.y * s;
  out.z += b.z * s;
  return out;
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

export function lenSq(a: Vec3): number {
  return a.x * a.x + a.y * a.y + a.z * a.z;
}

export function len(a: Vec3): number {
  return Math.sqrt(lenSq(a));
}

export function distSq(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

export function dist(a: Vec3, b: Vec3): number {
  return Math.sqrt(distSq(a, b));
}

/** Distance in the XZ (top-down) plane. */
export function distXZ(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Unit vector; returns (0, 0, 0) for a zero vector. */
export function normalize(a: Vec3): Vec3 {
  const l = len(a);
  return l > 1e-12 ? scale(a, 1 / l) : vec3();
}

export function lerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

export function lerpTo(out: Vec3, a: Vec3, b: Vec3, t: number): Vec3 {
  return setTo(out, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
}

/** Rotates `a` around +Y by `yaw` (same as three.js rotation.y). */
export function rotateY(a: Vec3, yaw: number): Vec3 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: a.x * c + a.z * s, y: a.y, z: -a.x * s + a.z * c };
}

/** Horizontal unit facing for a yaw: (-sin yaw, 0, -cos yaw). yaw 0 -> -Z, π/2 -> -X, π -> +Z. */
export function yawToDir(yaw: number): Vec3 {
  return { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) };
}

/** Yaw that faces the horizontal direction (dx, dz). Inverse of yawToDir. */
export function dirToYaw(dx: number, dz: number): number {
  return Math.atan2(-dx, -dz);
}

/** Yaw for looking from `from` toward `to` in the XZ plane. */
export function yawTowards(from: Vec3, to: Vec3): number {
  return dirToYaw(to.x - from.x, to.z - from.z);
}

/** Wraps an angle to (-π, π]. */
export function wrapAngle(a: number): number {
  const twoPi = Math.PI * 2;
  let r = (a + Math.PI) % twoPi;
  if (r <= 0) r += twoPi;
  return r - Math.PI;
}

/** Signed smallest difference b - a, in (-π, π]. */
export function angleDelta(a: number, b: number): number {
  return wrapAngle(b - a);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
