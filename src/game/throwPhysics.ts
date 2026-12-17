import { FIXED_DT, GRAVITY, ITEM_SPECS } from './constants';
import {
  emptyContact,
  nearAabb,
  shapeAabb,
  shapeOf,
  sphereContact,
  type Aabb,
  type Contact,
  type Shape,
  type SphereShape,
} from './geometry';
import type { BinDef, ItemKind, ItemSpec, LevelDef, ProjectileState, Surface, TargetDef, Vec3 } from './types';
import { clone, distXZ, vec3 } from './vec3';
import { fanYaw, windAt } from './wind';

/**
 * Projectile simulation: semi-implicit Euler with gravity, quadratic drag relative to the fan air, and contacts
 * against the room box, level colliders, open bins and target spheres. Each fixed step is split into substeps
 * so a projectile never travels more than half its radius at once (no tunneling through glass or rims).
 * Pure and deterministic: the same world, env and start state always produce the same trajectory.
 */

/** Multipliers applied to the item's restitution / friction for each surface. */
export const SURFACE_RESPONSE: Record<Surface, { restitution: number; friction: number }> = {
  floor: { restitution: 0.9, friction: 1 },
  desk: { restitution: 1, friction: 0.9 },
  wall: { restitution: 1, friction: 0.8 },
  // Glass is dead and thuddy: balls slump off it instead of banking into the bin below.
  glass: { restitution: 0.08, friction: 1.4 },
  bin: { restitution: 1.3, friction: 0.55 },
  character: { restitution: 0.8, friction: 1.1 },
  soft: { restitution: 0.4, friction: 1.6 },
};

export const PHYSICS_TUNING = {
  maxSubsteps: 32,
  /** Max travel per substep, as a fraction of the projectile radius. */
  substepTravel: 0.5,
  /** Slower impacts (m/s) don't bounce: the normal velocity is removed (resting / rolling contact). */
  bounceMinSpeed: 0.45,
  /** Impacts at least this fast (m/s) produce bounce events. */
  eventMinSpeed: 0.4,
  /** Rolling deceleration on supporting surfaces, m/s² (times the surface friction multiplier). */
  rollDecel: 2.4,
  /** Contacts whose normal has at least this Y component support the projectile. */
  supportNormalY: 0.55,
  restSpeed: 0.12,
  /** Seconds a supported projectile must stay slower than restSpeed to come to rest. */
  restTime: 0.15,
  /** Rim contacts closer together than this (s) count as one touch. */
  rimTouchGap: 0.08,
  /** Fraction of the radius below the rim circle that still counts as a rim (not wall) contact. */
  rimBand: 0.3,
  /** Height of the bin's inner floor above its base. */
  binFloor: 0.012,
  /** Spin decay per second in flight. */
  spinDamping: 0.35,
  /** Safety net: anything still moving after this many seconds is put to rest. */
  maxAge: 20,
} as const;

const T = PHYSICS_TUNING;

export interface PhysicsCollider {
  id: string;
  shape: Shape;
  aabb: Aabb;
  surface: Surface;
  /** Watcher whose body this is (absent while that watcher is away). */
  ownerId: string | null;
}

/**
 * Open bin as a profile in the (radial distance, y) half-plane: a vertical wall segment at `wallR` from `y0` to
 * `rimY` and an inner floor segment, both thickened by `tube`. The wall's top end is the rim (a torus).
 */
export interface PhysicsBin {
  def: BinDef;
  cx: number;
  cz: number;
  wallR: number;
  tube: number;
  y0: number;
  rimY: number;
  floorY: number;
}

export interface PhysicsTarget {
  def: TargetDef;
  shape: SphereShape;
  surface: Surface;
}

export interface PhysicsWorld {
  level: LevelDef;
  colliders: PhysicsCollider[];
  bins: PhysicsBin[];
  targets: PhysicsTarget[];
}

/** Per-step inputs that change over time. */
export interface PhysicsEnv {
  /** Current yaw per level fan (same order as level.fans). */
  fanYaws: readonly number[];
  fansOn: readonly boolean[];
  /** Watchers that are away: their body colliders and targets are skipped. */
  absent: ReadonlySet<string>;
}

/** Simulation wrapper around the `ProjectileState` exposed in SessionState. */
export interface Projectile {
  readonly s: ProjectileState;
  readonly origin: Vec3;
  rimTouches: number;
  lastRimAge: number;
  readonly hitTargets: string[];
  restTimer: number;
  /** Touched a supporting surface during the last step (rolling or resting rather than flying). */
  supported: boolean;
}

export type PhysicsEvent =
  | {
      type: 'bounce';
      surface: Surface;
      /** Collider id, bin id for bin walls, null for room faces. */
      colliderId: string | null;
      ownerId: string | null;
      pos: Vec3;
      normal: Vec3;
      impactSpeed: number;
      /** Soft landing that makes no noise (a bin's inner floor). */
      quiet: boolean;
    }
  | { type: 'rim'; binId: string; pos: Vec3; impactSpeed: number }
  | { type: 'score'; binId: string; rimTouches: number; distance: number; pos: Vec3; speed: number }
  | { type: 'target'; targetId: string; watcherId: string | null; pos: Vec3; impactSpeed: number }
  | { type: 'rest'; pos: Vec3; binId: string | null };

export type PhysicsSink = (e: PhysicsEvent, p: Projectile) => void;

export function createPhysicsWorld(level: LevelDef): PhysicsWorld {
  const colliders = level.colliders.map((c): PhysicsCollider => {
    const shape = shapeOf(c);
    return { id: c.id, shape, aabb: shapeAabb(shape), surface: c.surface, ownerId: bodyOwner(level, c.surface, shape) };
  });
  const bins = level.bins.map(
    (b): PhysicsBin => ({
      def: b,
      cx: b.base.x,
      cz: b.base.z,
      wallR: b.radius - b.rimThickness,
      tube: b.rimThickness,
      y0: b.base.y,
      rimY: b.base.y + b.height - b.rimThickness,
      floorY: b.base.y + T.binFloor,
    }),
  );
  const targets = level.targets.map(
    (t): PhysicsTarget => ({
      def: t,
      shape: { kind: 'sphere', cx: t.center.x, cy: t.center.y, cz: t.center.z, r: t.radius },
      surface: t.kind === 'head' ? 'character' : 'desk',
    }),
  );
  return { level, colliders, bins, targets };
}

/** A 'character' collider belongs to the watcher standing on it. */
function bodyOwner(level: LevelDef, surface: Surface, shape: Shape): string | null {
  if (surface !== 'character') return null;
  const at = vec3(shape.cx, 0, shape.cz);
  const owner = level.watchers.find((w) => distXZ(w.position, at) <= w.bodyRadius + 0.2);
  return owner?.id ?? null;
}

export function createProjectile(id: number, kind: ItemKind, origin: Vec3, velocity: Vec3, spin: Vec3): Projectile {
  return {
    s: {
      id,
      kind,
      pos: clone(origin),
      prevPos: clone(origin),
      vel: clone(velocity),
      rot: vec3(),
      spin: clone(spin),
      resting: false,
      binId: null,
      age: 0,
      bounces: 0,
    },
    origin: clone(origin),
    rimTouches: 0,
    lastRimAge: -Infinity,
    hitTargets: [],
    restTimer: 0,
    supported: false,
  };
}

/** Flying: neither resting, nor in a bin, nor rolling along a surface. */
export function isAirborne(p: Projectile): boolean {
  return !p.s.resting && p.s.binId === null && !p.supported;
}

/** Still on its initial flight from the hand: airborne and has not touched anything yet. */
export function isInFlight(p: Projectile): boolean {
  return isAirborne(p) && p.s.bounces === 0 && p.hitTargets.length === 0 && p.rimTouches === 0;
}

const wind = vec3();
const contact: Contact = emptyContact();

/** Advances one projectile by `dt` (one fixed step), reporting what happened through `sink`. */
export function stepProjectile(world: PhysicsWorld, p: Projectile, dt: number, env: PhysicsEnv, sink: PhysicsSink): void {
  const s = p.s;
  s.prevPos.x = s.pos.x;
  s.prevPos.y = s.pos.y;
  s.prevPos.z = s.pos.z;
  if (s.resting) return;

  const spec = ITEM_SPECS[s.kind];
  s.age += dt;
  windAt(world.level.fans, env.fanYaws, env.fansOn, s.pos, wind);

  const speed = Math.hypot(s.vel.x, s.vel.y, s.vel.z);
  const n = Math.min(T.maxSubsteps, Math.max(1, Math.ceil((speed * dt) / (spec.radius * T.substepTravel))));
  const h = dt / n;
  p.supported = false;
  for (let i = 0; i < n; i++) {
    integrate(s, spec, h);
    collide(world, p, spec, h, env, sink);
    if (s.binId === null) checkScore(world, p, spec, sink);
  }

  if (!p.supported) {
    const damp = Math.max(0, 1 - T.spinDamping * dt);
    s.spin.x *= damp;
    s.spin.y *= damp;
    s.spin.z *= damp;
  }
  s.rot.x += s.spin.x * dt;
  s.rot.y += s.spin.y * dt;
  s.rot.z += s.spin.z * dt;

  const v = Math.hypot(s.vel.x, s.vel.y, s.vel.z);
  p.restTimer = p.supported && v < T.restSpeed ? p.restTimer + dt : 0;
  if (p.restTimer >= T.restTime || s.age > T.maxAge || (s.age > T.maxAge / 2 && v < 0.5)) {
    s.resting = true;
    s.vel.x = s.vel.y = s.vel.z = 0;
    s.spin.x = s.spin.y = s.spin.z = 0;
    sink({ type: 'rest', pos: clone(s.pos), binId: s.binId }, p);
  }
}

function integrate(s: ProjectileState, spec: ItemSpec, h: number): void {
  const rx = s.vel.x - wind.x * spec.windFactor;
  const ry = s.vel.y - wind.y * spec.windFactor;
  const rz = s.vel.z - wind.z * spec.windFactor;
  const k = spec.dragK * Math.hypot(rx, ry, rz);
  s.vel.x -= k * rx * h;
  s.vel.y -= (GRAVITY + k * ry) * h;
  s.vel.z -= k * rz * h;
  s.pos.x += s.vel.x * h;
  s.pos.y += s.vel.y * h;
  s.pos.z += s.vel.z * h;
}

function collide(world: PhysicsWorld, p: Projectile, spec: ItemSpec, h: number, env: PhysicsEnv, sink: PhysicsSink): void {
  const s = p.s;
  const r = spec.radius;
  const { min, max, windowWalls } = world.level.room;

  roomFace(p, spec, h, 'y', min.y + r, 1, 'floor', sink);
  roomFace(p, spec, h, 'y', max.y - r, -1, 'wall', sink);
  roomFace(p, spec, h, 'x', min.x + r, 1, windowWalls.includes('minX') ? 'glass' : 'wall', sink);
  roomFace(p, spec, h, 'x', max.x - r, -1, windowWalls.includes('maxX') ? 'glass' : 'wall', sink);
  roomFace(p, spec, h, 'z', min.z + r, 1, windowWalls.includes('minZ') ? 'glass' : 'wall', sink);
  roomFace(p, spec, h, 'z', max.z - r, -1, windowWalls.includes('maxZ') ? 'glass' : 'wall', sink);

  for (const c of world.colliders) {
    if (c.ownerId !== null && env.absent.has(c.ownerId)) continue;
    if (!nearAabb(c.aabb, s.pos, r) || !sphereContact(c.shape, s.pos, r, contact)) continue;
    const impact = respond(p, spec, contact, c.surface, h);
    if (impact >= T.eventMinSpeed) {
      sink(bounceEvent(c.surface, c.id, c.ownerId, s.pos, impact, false), p);
    }
  }

  // Once scored, contacts inside the bin are muffled: swishes are silent, rim and outer-wall hits clank.
  const scored = s.binId !== null;
  for (const b of world.bins) {
    if (binWallContact(b, s.pos, r, contact)) {
      const rim = s.pos.y > b.rimY - r * T.rimBand;
      const impact = respond(p, spec, contact, 'bin', h);
      if (rim && !scored) {
        if (impact >= T.eventMinSpeed / 2 && s.age - p.lastRimAge > T.rimTouchGap) {
          p.rimTouches++;
          sink({ type: 'rim', binId: b.def.id, pos: clone(s.pos), impactSpeed: impact }, p);
        }
        p.lastRimAge = s.age;
      } else if (impact >= T.eventMinSpeed) {
        sink(bounceEvent('bin', b.def.id, null, s.pos, impact, scored), p);
      }
    }
    if (binFloorContact(b, s.pos, r, contact)) {
      const impact = respond(p, spec, contact, 'bin', h);
      if (impact >= T.eventMinSpeed) sink(bounceEvent('bin', b.def.id, null, s.pos, impact, true), p);
    }
  }

  for (const t of world.targets) {
    if (t.def.watcherId !== null && env.absent.has(t.def.watcherId)) continue;
    if (!sphereContact(t.shape, s.pos, r, contact)) continue;
    const impact = respond(p, spec, contact, t.surface, h);
    if (impact >= T.eventMinSpeed && s.binId === null && !p.hitTargets.includes(t.def.id)) {
      p.hitTargets.push(t.def.id);
      sink({ type: 'target', targetId: t.def.id, watcherId: t.def.watcherId, pos: clone(s.pos), impactSpeed: impact }, p);
    }
  }
}

/** Axis-aligned room face at `bound` (already offset by the radius); sign +1 = min face, -1 = max face. */
function roomFace(p: Projectile, spec: ItemSpec, h: number, axis: 'x' | 'y' | 'z', bound: number, sign: 1 | -1, surface: Surface, sink: PhysicsSink): void {
  const s = p.s;
  const depth = (bound - s.pos[axis]) * sign;
  if (depth <= 0) return;
  contact.nx = axis === 'x' ? sign : 0;
  contact.ny = axis === 'y' ? sign : 0;
  contact.nz = axis === 'z' ? sign : 0;
  contact.depth = depth;
  const impact = respond(p, spec, contact, surface, h);
  if (impact >= T.eventMinSpeed) sink(bounceEvent(surface, null, null, s.pos, impact, false), p);
}

function bounceEvent(surface: Surface, colliderId: string | null, ownerId: string | null, pos: Vec3, impactSpeed: number, quiet: boolean): PhysicsEvent {
  return { type: 'bounce', surface, colliderId, ownerId, pos: clone(pos), normal: normalOf(contact), impactSpeed, quiet };
}

/**
 * Pushes the projectile out of a contact and applies the velocity response. Returns the impact speed (normal
 * approach speed, 0 when separating). Fast impacts bounce with restitution and lose tangential speed; slow
 * ones become resting/rolling contacts.
 */
function respond(p: Projectile, spec: ItemSpec, c: Contact, surface: Surface, h: number): number {
  const s = p.s;
  const resp = SURFACE_RESPONSE[surface];
  s.pos.x += c.nx * c.depth;
  s.pos.y += c.ny * c.depth;
  s.pos.z += c.nz * c.depth;
  const support = c.ny >= T.supportNormalY;
  if (support) p.supported = true;

  const vn = s.vel.x * c.nx + s.vel.y * c.ny + s.vel.z * c.nz;
  if (vn >= 0) return 0;
  const impact = -vn;
  let tx = s.vel.x - vn * c.nx;
  let ty = s.vel.y - vn * c.ny;
  let tz = s.vel.z - vn * c.nz;
  let bounce = 0;

  if (impact > T.bounceMinSpeed) {
    const keep = 1 - Math.min(1, spec.friction * resp.friction);
    tx *= keep;
    ty *= keep;
    tz *= keep;
    bounce = impact * Math.min(0.95, spec.restitution * resp.restitution);
    s.bounces++;
  } else if (support) {
    const tl = Math.hypot(tx, ty, tz);
    const k = tl > 1e-9 ? Math.max(0, tl - T.rollDecel * resp.friction * h) / tl : 0;
    tx *= k;
    ty *= k;
    tz *= k;
  }

  s.vel.x = tx + c.nx * bounce;
  s.vel.y = ty + c.ny * bounce;
  s.vel.z = tz + c.nz * bounce;
  // Roll without slipping: spin = n x v_t / r.
  const inv = 1 / spec.radius;
  s.spin.x = (c.ny * tz - c.nz * ty) * inv;
  s.spin.y = (c.nz * tx - c.nx * tz) * inv;
  s.spin.z = (c.nx * ty - c.ny * tx) * inv;
  return impact;
}

function normalOf(c: Contact): Vec3 {
  return { x: c.nx, y: c.ny, z: c.nz };
}

/** Bin wall (and rim at its top end) as a thick segment in the (radial, y) half-plane. */
function binWallContact(b: PhysicsBin, p: Vec3, r: number, out: Contact): boolean {
  const reach = b.tube + r;
  if (p.y > b.rimY + reach || p.y < b.y0 - reach) return false;
  const dx = p.x - b.cx;
  const dz = p.z - b.cz;
  const rho = Math.hypot(dx, dz);
  if (rho > b.wallR + reach || rho < b.wallR - reach) return false;
  const er = rho - b.wallR;
  const ey = p.y - Math.min(b.rimY, Math.max(b.y0, p.y));
  return profileContact(dx, dz, rho, er, ey, reach, out);
}

function binFloorContact(b: PhysicsBin, p: Vec3, r: number, out: Contact): boolean {
  const reach = b.tube + r;
  const ey = p.y - b.floorY;
  if (ey > reach || ey < -reach) return false;
  const dx = p.x - b.cx;
  const dz = p.z - b.cz;
  const rho = Math.hypot(dx, dz);
  if (rho > b.wallR) return false;
  return profileContact(dx, dz, rho, 0, ey, reach, out);
}

/** Maps a (radial, y) offset from the closest profile point to a world-space contact. */
function profileContact(dx: number, dz: number, rho: number, er: number, ey: number, reach: number, out: Contact): boolean {
  const d2 = er * er + ey * ey;
  if (d2 >= reach * reach) return false;
  const ux = rho > 1e-9 ? dx / rho : 1;
  const uz = rho > 1e-9 ? dz / rho : 0;
  const d = Math.sqrt(d2);
  if (d < 1e-9) {
    out.nx = 0;
    out.ny = 1;
    out.nz = 0;
  } else {
    out.nx = (ux * er) / d;
    out.ny = ey / d;
    out.nz = (uz * er) / d;
  }
  out.depth = reach - d;
  return true;
}

/** Scores once the center is inside the wall and below the rim. */
function checkScore(world: PhysicsWorld, p: Projectile, spec: ItemSpec, sink: PhysicsSink): void {
  const s = p.s;
  for (const b of world.bins) {
    const dx = s.pos.x - b.cx;
    const dz = s.pos.z - b.cz;
    const inner = b.wallR - b.tube;
    if (dx * dx + dz * dz >= inner * inner || s.pos.y >= b.rimY - spec.radius * 0.5 || s.pos.y <= b.y0) continue;
    s.binId = b.def.id;
    const speed = Math.hypot(s.vel.x, s.vel.y, s.vel.z);
    sink({ type: 'score', binId: b.def.id, rimTouches: p.rimTouches, distance: distXZ(p.origin, b.def.base), pos: clone(s.pos), speed }, p);
    return;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Offline simulation (tests, tuning, bots)
// ---------------------------------------------------------------------------------------------------------------

export interface SimulateOptions {
  kind?: ItemKind;
  /** Session time at launch; fan yaws follow fanYaw(fan, startTime + k * FIXED_DT). Default 0. */
  startTime?: number;
  /** Ignore fans (zero wind). */
  noWind?: boolean;
  absent?: ReadonlySet<string>;
  /** Simulated seconds before giving up. Default 8. */
  maxTime?: number;
  /** Stop at the first score or target hit instead of waiting for rest. */
  stopAtResult?: boolean;
  /** Called after every step. */
  onStep?: (s: Readonly<ProjectileState>) => void;
}

export interface ThrowOutcome {
  events: PhysicsEvent[];
  projectile: Projectile;
  binId: string | null;
  hitTargets: string[];
  /** Position of the first bounce off static geometry (not rims or targets), if any. */
  firstBounce: Vec3 | null;
  maxHeight: number;
  /** Simulated seconds. */
  time: number;
}

/** Simulates a single throw in isolation, exactly as the session would step it. */
export function simulateThrow(world: PhysicsWorld, origin: Vec3, velocity: Vec3, opts: SimulateOptions = {}): ThrowOutcome {
  const fans = world.level.fans;
  const fanYaws = fans.map((f) => fanYaw(f, opts.startTime ?? 0));
  const env: PhysicsEnv = { fanYaws, fansOn: fans.map(() => !opts.noWind), absent: opts.absent ?? new Set() };
  const p = createProjectile(1, opts.kind ?? 'paper', origin, velocity, vec3());
  const events: PhysicsEvent[] = [];
  let firstBounce: Vec3 | null = null;
  let maxHeight = origin.y;
  let done = false;
  const sink: PhysicsSink = (e) => {
    events.push(e);
    if (e.type === 'bounce' && !firstBounce) firstBounce = clone(e.pos);
    if (opts.stopAtResult && (e.type === 'score' || e.type === 'target')) done = true;
  };

  const maxSteps = Math.ceil((opts.maxTime ?? 8) / FIXED_DT);
  let steps = 0;
  while (steps < maxSteps && !p.s.resting && !done) {
    steps++;
    const t = (opts.startTime ?? 0) + steps * FIXED_DT;
    for (let i = 0; i < fans.length; i++) fanYaws[i] = fanYaw(fans[i], t);
    stepProjectile(world, p, FIXED_DT, env, sink);
    maxHeight = Math.max(maxHeight, p.s.pos.y);
    opts.onStep?.(p.s);
  }
  return { events, projectile: p, binId: p.s.binId, hitTargets: [...p.hitTargets], firstBounce, maxHeight, time: steps * FIXED_DT };
}
