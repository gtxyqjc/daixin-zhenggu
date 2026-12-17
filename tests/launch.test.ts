import { describe, expect, it } from 'vitest';
import { isThrowSwipe, launchSpeed, swipePower, swipeToLaunch, THROW_TUNING } from '../src/game/launch';
import { level01 } from '../src/game/levels/level01';
import { createPhysicsWorld, simulateThrow } from '../src/game/throwPhysics';
import { dirToYaw, yawToDir } from '../src/game/vec3';
import { calmLevel01, searchSwipes, throwHits } from './helpers';

const flick = { dx: 0, dy: 0.35, durationMs: 160 };

describe('conventions', () => {
  it('yaw 0 faces -Z, +π/2 faces -X, π faces +Z', () => {
    expect(yawToDir(0).z).toBeCloseTo(-1);
    expect(yawToDir(Math.PI / 2).x).toBeCloseTo(-1);
    expect(yawToDir(Math.PI).z).toBeCloseTo(1);
    const d = yawToDir(0.7);
    expect(dirToYaw(d.x, d.z)).toBeCloseTo(0.7);
  });
});

describe('swipe mapping', () => {
  it('needs a mostly upward swipe; right aims right; harder launches faster', () => {
    expect(isThrowSwipe(flick)).toBe(true);
    expect(isThrowSwipe({ dx: 0.3, dy: 0.05, durationMs: 150 })).toBe(false);
    expect(isThrowSwipe({ dx: 0, dy: -0.3, durationMs: 150 })).toBe(false);
    const right = swipeToLaunch({ dx: 0.1, dy: 0.35, durationMs: 160 }, level01);
    expect(right.x).toBeGreaterThan(0);
    expect(right.z).toBeLessThan(0);
    const soft = swipeToLaunch({ dx: 0, dy: 0.15, durationMs: 300 }, level01);
    const hard = swipeToLaunch({ dx: 0, dy: 0.5, durationMs: 120 }, level01);
    expect(Math.hypot(hard.x, hard.y, hard.z)).toBeGreaterThan(Math.hypot(soft.x, soft.y, soft.z));
  });

  it('maps power 0..1 monotonically onto the launch speed range', () => {
    expect(launchSpeed(0)).toBe(THROW_TUNING.minLaunchSpeed);
    expect(launchSpeed(1)).toBe(THROW_TUNING.maxLaunchSpeed);
    for (let p = 0; p < 1; p += 0.05) expect(launchSpeed(p + 0.05)).toBeGreaterThan(launchSpeed(p));
    expect(swipePower({ dx: 0, dy: 0.6, durationMs: 60 })).toBe(1);
  });

  it('documented example swipes score in both bins and hit 卷王 under zero wind', () => {
    const world = createPhysicsWorld(calmLevel01);
    expect(throwHits(world, { dx: -0.09, dy: 0.3, durationMs: 180 }, { bin: 'binNear' })).toBe(true);
    expect(throwHits(world, { dx: 0.17, dy: 0.42, durationMs: 160 }, { target: 'juanwangHead' })).toBe(true);
    expect(throwHits(world, { dx: -0.1, dy: 0.34, durationMs: 70 }, { bin: 'binBoss' })).toBe(true);
  });

  it('has a findable set of scoring swipes; the boss-door bin is a narrow skill shot', () => {
    const near = searchSwipes(calmLevel01, { bin: 'binNear' });
    const boss = searchSwipes(calmLevel01, { bin: 'binBoss' });
    expect(near.length).toBeGreaterThan(100);
    expect(boss.length).toBeGreaterThan(0);
    expect(boss.length).toBeLessThan(near.length / 20);
    // Casual flicks score near; only a precise strong flick reaches the boss bin.
    const nearPower = near.map((c) => swipePower(c.swipe));
    const bossPower = boss.map((c) => swipePower(c.swipe));
    expect(Math.max(...nearPower)).toBeLessThan(0.45);
    expect(Math.min(...bossPower)).toBeGreaterThan(0.8);
    expect(Math.max(...bossPower) - Math.min(...bossPower)).toBeLessThan(0.03);
  });

  it('flicking harder than the boss-door band does not bank in off the glass', () => {
    const world = createPhysicsWorld(calmLevel01);
    for (let dy = 0.36; dy <= 0.56; dy += 0.02) {
      const swipe = { dx: -0.1 * (dy / 0.34), dy, durationMs: 70 };
      if (swipePower(swipe) < 0.9) continue;
      expect(throwHits(world, swipe, { bin: 'binBoss' })).toBe(false);
    }
  });

  it('weak swipes fall short of the near bin', () => {
    const world = createPhysicsWorld(calmLevel01);
    const bin = level01.bins.find((b) => b.id === 'binNear')!;
    for (let dy = 0.08; dy <= 0.3; dy += 0.02) {
      for (const durationMs of [180, 240, 320]) {
        const swipe = { dx: -0.3 * dy, dy, durationMs };
        if (swipePower(swipe) >= 0.2) continue;
        const out = simulateThrow(world, level01.player.throwOrigin, swipeToLaunch(swipe, level01));
        expect(out.binId).toBeNull();
        expect(out.firstBounce!.z).toBeGreaterThan(bin.base.z + bin.radius);
      }
    }
  });
});
