import type { ItemKind, LevelDef, SwipeInput, SwipeToLaunch, Vec3 } from './types';
import { clamp, clamp01, mix } from './vec3';

/**
 * Swipe -> launch velocity tuning. Swipe lengths are in viewport heights (vh), speeds in vh per second.
 * - Power (0..1) blends swipe speed and length.
 * - Launch speed follows `speedCurve`, a piecewise-linear map from power to m/s that is deliberately flat in the
 *   casual-flick band (power ~0.2..0.4 lands around the near bin) and steep at the top (only strong flicks reach
 *   the boss-door bin).
 * - Aim yaw = swipe angle off vertical * aimGain. With gain 0.4, swiping from the lower middle of the screen
 *   toward an object on screen sends the ball roughly at it.
 * - Elevation is fixed, so distance is purely a matter of flick strength.
 * Reference (paper, zero wind, aimed at the center): near bin 5.26..5.54 m/s (power ~0.25..0.35), 卷王's head
 * 7.25..8.15 m/s (~0.58..0.66), boss-door bin only 11.16..11.46 m/s (~0.857..0.875: a skill shot; the glass
 * behind it is dead, so overshoots drop behind the bin).
 * Example swipes (dx, dy in vh, ms): near bin (-0.09, 0.30, 180), head (+0.17, 0.42, 160), boss bin
 * (-0.10, 0.34, 70).
 */
export const THROW_TUNING = {
  minSwipeLen: 0.06,
  maxSwipeLen: 0.55,
  minSwipeSpeed: 0.8,
  maxSwipeSpeed: 5,
  /** Weight of swipe speed vs length in power. */
  speedWeight: 0.65,
  /** [power, launch speed m/s] pairs, ascending in power, spanning 0..1. */
  speedCurve: [
    [0, 3.2],
    [0.15, 4.95],
    [0.45, 5.85],
    [0.7, 8.6],
    [1, 13.5],
  ] as readonly (readonly [number, number])[],
  /** End points of speedCurve (launch speed at power 0 and 1), handy for normalizing effects. */
  minLaunchSpeed: 3.2,
  maxLaunchSpeed: 13.5,
  /** Aim yaw = swipe angle off vertical * aimGain, clamped to ±maxAim. */
  aimGain: 0.4,
  maxAim: 0.45,
  /** Launch elevation above horizontal, radians. */
  elevation: 0.55,
  /** Throws must be mostly upward: dy >= |dx| * this. */
  minUpwardRatio: 0.5,
} as const;

/** True when a gesture should count as a throw rather than a tap or sideways drag. */
export function isThrowSwipe(swipe: SwipeInput): boolean {
  return swipe.dy >= THROW_TUNING.minSwipeLen && swipe.dy >= Math.abs(swipe.dx) * THROW_TUNING.minUpwardRatio;
}

/** 0..1 throw strength for a swipe. */
export function swipePower(swipe: SwipeInput): number {
  const t = THROW_TUNING;
  const length = Math.hypot(swipe.dx, swipe.dy);
  const seconds = Math.max(swipe.durationMs, 16) / 1000;
  const pSpeed = clamp01((length / seconds - t.minSwipeSpeed) / (t.maxSwipeSpeed - t.minSwipeSpeed));
  const pLength = clamp01((length - t.minSwipeLen) / (t.maxSwipeLen - t.minSwipeLen));
  return pSpeed * t.speedWeight + pLength * (1 - t.speedWeight);
}

/** Launch speed (m/s) for a power in 0..1. */
export function launchSpeed(power: number): number {
  const curve = THROW_TUNING.speedCurve;
  const p = clamp01(power);
  for (let i = 1; i < curve.length; i++) {
    const [p1, v1] = curve[i];
    if (p <= p1) {
      const [p0, v0] = curve[i - 1];
      return mix(v0, v1, (p - p0) / (p1 - p0));
    }
  }
  return curve[curve.length - 1][1];
}

/** Aim offset to the right of the player's facing, radians (positive = right). */
export function swipeAim(swipe: SwipeInput): number {
  const t = THROW_TUNING;
  return clamp(Math.atan2(swipe.dx, Math.max(swipe.dy, 1e-3)) * t.aimGain, -t.maxAim, t.maxAim);
}

export const swipeToLaunch: SwipeToLaunch = (swipe: SwipeInput, level: LevelDef, _kind: ItemKind = 'paper'): Vec3 => {
  const t = THROW_TUNING;
  const speed = launchSpeed(swipePower(swipe));
  const yaw = level.player.yaw - swipeAim(swipe);
  const horizontal = Math.cos(t.elevation) * speed;
  return { x: -Math.sin(yaw) * horizontal, y: Math.sin(t.elevation) * speed, z: -Math.cos(yaw) * horizontal };
};
