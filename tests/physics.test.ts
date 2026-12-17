import { describe, expect, it } from 'vitest';
import { ITEM_SPECS } from '../src/game/constants';
import { emptyContact, shapeOf, sphereContact } from '../src/game/geometry';
import { swipeToLaunch } from '../src/game/launch';
import { level01 } from '../src/game/levels/level01';
import { createPhysicsWorld, simulateThrow, type PhysicsEvent } from '../src/game/throwPhysics';
import type { FanDef, LevelDef, Vec3 } from '../src/game/types';
import { distXZ, vec3 as v, yawToDir } from '../src/game/vec3';
import { calmLevel01, makeTestLevel } from './helpers';

const R = ITEM_SPECS.paper.radius;
const origin = level01.player.throwOrigin;
const nearBin = level01.bins.find((b) => b.id === 'binNear')!;
const nearSwipe = { dx: -0.09, dy: 0.3, durationMs: 180 };

const ofType = <K extends PhysicsEvent['type']>(events: PhysicsEvent[], type: K) =>
  events.filter((e): e is Extract<PhysicsEvent, { type: K }> => e.type === type);

describe('throw physics', () => {
  it('produces identical trajectories for identical inputs', () => {
    const vel = swipeToLaunch(nearSwipe, level01);
    const a = simulateThrow(createPhysicsWorld(level01), origin, vel, { startTime: 3.2 });
    const b = simulateThrow(createPhysicsWorld(level01), origin, vel, { startTime: 3.2 });
    expect(b.projectile.s).toEqual(a.projectile.s);
    expect(b.events).toEqual(a.events);
    expect(a.events.length).toBeGreaterThan(0);
  });

  it('wind pushes the landing point along the fan direction', () => {
    const fan: FanDef = {
      id: 'fan',
      head: v(-2.5, 1.4, -2.5),
      baseYaw: -Math.PI / 2,
      oscAmplitude: 0,
      oscPeriod: 8,
      oscPhase: 0,
      airSpeed: 4,
      reach: 6,
      coneHalfAngle: 0.6,
    };
    const world = createPhysicsWorld(makeTestLevel({ bins: [], targets: [], fans: [fan] }));
    const vel = v(0, 3.5, -5);
    const calm = simulateThrow(world, origin, vel, { noWind: true }).firstBounce!;
    const windy = simulateThrow(world, origin, vel).firstBounce!;
    expect(windy.x - calm.x).toBeGreaterThan(0.1);
    expect(Math.abs(windy.z - calm.z)).toBeLessThan(windy.x - calm.x);

    // Same check on the real level with its fan frozen at the center of its sweep.
    const frozen: LevelDef = { ...level01, fans: level01.fans.map((f) => ({ ...f, oscAmplitude: 0 })) };
    const real = createPhysicsWorld(frozen);
    const launch = swipeToLaunch(nearSwipe, level01);
    const arrival = (noWind: boolean): Vec3 => {
      let hit: Vec3 | null = null;
      simulateThrow(real, origin, launch, {
        noWind,
        onStep: (s) => {
          if (!hit && s.vel.y < 0 && s.pos.y < 0.6) hit = { ...s.pos };
        },
      });
      return hit!;
    };
    const a = arrival(true);
    const b = arrival(false);
    const blow = yawToDir(frozen.fans[0].baseYaw);
    expect((b.x - a.x) * blow.x + (b.z - a.z) * blow.z).toBeGreaterThan(0.1);
  });

  it('scores a ball dropped into a bin and rests it inside', () => {
    const world = createPhysicsWorld(calmLevel01);
    const out = simulateThrow(world, v(nearBin.base.x, 1.2, nearBin.base.z), v(0, 0, 0));
    const [score] = ofType(out.events, 'score');
    expect(score).toMatchObject({ binId: 'binNear', rimTouches: 0 });
    expect(ofType(out.events, 'rest')).toEqual([expect.objectContaining({ binId: 'binNear' })]);
    const p = out.projectile.s;
    expect(p.resting).toBe(true);
    expect(distXZ(p.pos, nearBin.base)).toBeLessThan(nearBin.radius - R);
    expect(p.pos.y).toBeLessThan(nearBin.height);
    // Swishes are silent: nothing inside the bin produces a noisy bounce.
    expect(ofType(out.events, 'bounce').every((e) => e.quiet)).toBe(true);
  });

  it('bounces off the rim, sometimes in and sometimes out', () => {
    const world = createPhysicsWorld(calmLevel01);
    const wallR = nearBin.radius - nearBin.rimThickness;
    let rimIn = 0;
    let rimOut = 0;
    for (let off = wallR - 0.06; off <= wallR + 0.06; off += 0.004) {
      const drop = v(nearBin.base.x + off, 1, nearBin.base.z + 0.01);
      const out = simulateThrow(world, drop, v(0, 0, -0.3));
      const rims = ofType(out.events, 'rim');
      if (rims.length === 0) continue;
      expect(rims[0].binId).toBe('binNear');
      expect(out.projectile.rimTouches).toBe(rims.length);
      if (out.binId) rimIn++;
      else rimOut++;
    }
    expect(rimIn).toBeGreaterThan(0);
    expect(rimOut).toBeGreaterThan(0);
  });

  it('never tunnels through glass or a bin wall, even far above max launch speed', () => {
    const world = createPhysicsWorld(calmLevel01);
    const glass = level01.colliders.find((c) => c.id === 'bossGlassRight')!;
    if (glass.shape !== 'box') throw new Error('expected a box');
    const front = glass.center.z + glass.half.z;
    let minZ = Infinity;
    const out = simulateThrow(world, v(1.2, 1.4, -6.5), v(0, 0, -40), { maxTime: 0.5, onStep: (s) => (minZ = Math.min(minZ, s.pos.z)) });
    expect(ofType(out.events, 'bounce')[0]).toMatchObject({ surface: 'glass', colliderId: 'bossGlassRight' });
    expect(minZ).toBeGreaterThan(front + R - 0.01);

    let minRho = Infinity;
    simulateThrow(world, v(nearBin.base.x - 2, 0.2, nearBin.base.z), v(40, 0, 0), {
      maxTime: 0.3,
      onStep: (s) => (minRho = Math.min(minRho, distXZ(s.pos, nearBin.base))),
    });
    expect(minRho).toBeGreaterThan(nearBin.radius + R - 0.01);
  });

  it('glass is dead: an overshoot thuds off the boss office and drops behind the boss-door bin', () => {
    const world = createPhysicsWorld(calmLevel01);
    const bin = level01.bins.find((b) => b.id === 'binBoss')!;
    const yaw = Math.atan2(-(bin.base.x - origin.x), -(bin.base.z - origin.z));
    for (const speed of [12, 12.5, 13, 13.5]) {
      const h = Math.cos(0.55) * speed;
      const out = simulateThrow(world, origin, v(-Math.sin(yaw) * h, Math.sin(0.55) * speed, -Math.cos(yaw) * h));
      const glass = ofType(out.events, 'bounce').find((e) => e.surface === 'glass');
      expect(glass).toBeDefined();
      expect(out.binId).toBeNull();
      // Barely any rebound off the pane.
      expect(Math.abs(out.projectile.s.pos.z - bin.base.z)).toBeLessThan(1.2);
    }
  });

  it('comes to rest on the floor and stays put', () => {
    const world = createPhysicsWorld(calmLevel01);
    const out = simulateThrow(world, origin, swipeToLaunch({ dx: 0.05, dy: 0.15, durationMs: 250 }, level01));
    const p = out.projectile.s;
    expect(p.resting).toBe(true);
    expect(p.vel).toEqual(v(0, 0, 0));
    expect(p.pos.y).toBeCloseTo(R, 4);
    expect(ofType(out.events, 'rest')).toHaveLength(1);
    expect(out.time).toBeLessThan(5);
  });

  it('collides with yawed boxes using the rotated face normal', () => {
    const contact = emptyContact();
    const box = shapeOf({ id: 'b', shape: 'box', center: v(0, 0, 0), half: v(1, 1, 0.1), yaw: Math.PI / 4, surface: 'desk', prop: 'none' });
    // The local +Z face normal rotated by yaw π/4 points to (sin, 0, cos) = (0.707, 0, 0.707).
    const n = { x: Math.SQRT1_2, z: Math.SQRT1_2 };
    expect(sphereContact(box, v(n.x * 0.12, 0, n.z * 0.12), 0.05, contact)).toBe(true);
    expect(contact.nx).toBeCloseTo(n.x);
    expect(contact.nz).toBeCloseTo(n.z);
    expect(contact.depth).toBeCloseTo(0.03);
    expect(sphereContact(box, v(n.x * 0.2, 0, n.z * 0.2), 0.05, contact)).toBe(false);

    const ball = shapeOf({ id: 's', shape: 'sphere', center: v(0, 1, 0), radius: 0.2, surface: 'soft', prop: 'none' });
    expect(sphereContact(ball, v(0.22, 1, 0), 0.05, contact)).toBe(true);
    expect(contact.nx).toBeCloseTo(1);
    expect(contact.depth).toBeCloseTo(0.03);
    const post = shapeOf({ id: 'c', shape: 'cylinder', base: v(0, 0, 0), radius: 0.2, height: 1, surface: 'desk', prop: 'none' });
    expect(sphereContact(post, v(0, 1.04, 0.1), 0.05, contact)).toBe(true);
    expect(contact.ny).toBeCloseTo(1);
    expect(sphereContact(post, v(0, 0.5, -0.24), 0.05, contact)).toBe(true);
    expect(contact.nz).toBeCloseTo(-1);
    expect(sphereContact(post, v(0.3, 0.5, 0), 0.05, contact)).toBe(false);

    // The open boss door lies along Z (yaw -π/2): a ball flying +X bounces back off it.
    const world = createPhysicsWorld(calmLevel01);
    const out = simulateThrow(world, v(-0.2, 1, -8.2), v(4, 0, 0), { maxTime: 0.4 });
    const [bounce] = ofType(out.events, 'bounce');
    expect(bounce).toMatchObject({ colliderId: 'bossDoor', surface: 'glass' });
    expect(bounce.normal.x).toBeCloseTo(-1);
  });

  it('registers a target hit once and bounces off it; absent owners do not block', () => {
    const world = createPhysicsWorld(calmLevel01);
    const head = level01.targets.find((t) => t.id === 'juanwangHead')!;
    const start = v(head.center.x, head.center.y, head.center.z + 0.8);
    const out = simulateThrow(world, start, v(0, 0, -6), { maxTime: 1 });
    expect(ofType(out.events, 'target')).toEqual([expect.objectContaining({ targetId: 'juanwangHead', watcherId: 'juanwang' })]);
    expect(out.projectile.s.pos.z).toBeGreaterThan(head.center.z);

    const boss = level01.targets.find((t) => t.id === 'bossHead')!;
    const atBoss = v(boss.center.x, boss.center.y, boss.center.z + 0.5);
    expect(simulateThrow(world, atBoss, v(0, 0, -6), { maxTime: 0.3 }).hitTargets).toEqual(['bossHead']);
    expect(simulateThrow(world, atBoss, v(0, 0, -6), { maxTime: 0.3, absent: new Set(['boss']) }).hitTargets).toEqual([]);
  });
});
