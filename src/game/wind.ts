import type { FanDef, Vec3 } from './types';

/** Current facing yaw of an oscillating fan (see FanDef). */
export function fanYaw(fan: FanDef, time: number): number {
  return fan.baseYaw + fan.oscAmplitude * Math.sin((2 * Math.PI * time) / fan.oscPeriod + fan.oscPhase);
}

/** +1 / -1 while the fan sweeps toward larger / smaller yaw. */
export function fanSweepSign(fan: FanDef, time: number): number {
  return Math.cos((2 * Math.PI * time) / fan.oscPeriod + fan.oscPhase) >= 0 ? 1 : -1;
}

/**
 * Adds one fan's air velocity (m/s) at `p` into `out`. Air moves along the fan's facing; speed falls off
 * linearly with distance (airSpeed at the head, 0 at reach) and smoothly toward the cone edge (1 - (θ/half)²).
 */
export function addFanWind(fan: FanDef, yaw: number, p: Vec3, out: Vec3): Vec3 {
  const dx = p.x - fan.head.x;
  const dy = p.y - fan.head.y;
  const dz = p.z - fan.head.z;
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-6 || d >= fan.reach) return out;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const cosA = (dx * fx + dz * fz) / d;
  if (cosA <= Math.cos(fan.coneHalfAngle)) return out;
  const t = Math.acos(Math.min(1, cosA)) / fan.coneHalfAngle;
  const speed = fan.airSpeed * (1 - d / fan.reach) * (1 - t * t);
  out.x += fx * speed;
  out.z += fz * speed;
  return out;
}

/** Total air velocity at `p` from every fan that is on. `yaws[i]` / `on[i]` belong to `fans[i]`. */
export function windAt(
  fans: readonly FanDef[],
  yaws: readonly number[],
  on: readonly boolean[],
  p: Vec3,
  out: Vec3,
): Vec3 {
  out.x = 0;
  out.y = 0;
  out.z = 0;
  for (let i = 0; i < fans.length; i++) if (on[i]) addFanWind(fans[i], yaws[i], p, out);
  return out;
}
